import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger, type TenantContext } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, givePlan, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockEmailProvider, MockPayments, MockReplyInbox } from "@mushin/integrations";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { addCreator, TEST_KEY } from "../creators/test-fixtures";
import { APPROACH_INTRO, createApproachService, hideContacts } from "./service";

const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
const payments = new MockPayments({ webhookSecret: "s".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
beforeEach(resetTables);
afterAll(() => db.close());

function setup(o: { failNext?: string; testRecipient?: string } = {}) {
  const provider = new MockEmailProvider();
  if (o.failNext) provider.failNext = o.failNext;
  const inbox = new MockReplyInbox();
  const service = createApproachService({ db, billing, provider, mailbox: "mushin.app@gmail.com", from: "MUSHIN <mushin.app@gmail.com>", inbox, testRecipient: o.testRecipient ?? null, encryptionKey: TEST_KEY, unsubscribeKey: Buffer.alloc(32, 3), appUrl: "https://app.test", logger, inboxEveryMs: 0 });
  return { provider, inbox, service };
}
async function customer(name = "Shan Foods"): Promise<TenantContext> {
  const ws = await createTestWorkspace();
  await ownerQuery(`update wp.workspaces set name = '${name}' where id = '${ws.workspaceId}'`);
  await db.withTenant(ws, (tx) => billing.startTrial(tx, ws.workspaceId));
  // The trial has no Approach emails (owner, 7 Dec): these tests send from a paid plan, keeping the trial credits.
  await givePlan(ws.workspaceId);
  return { ...ws, requestId: `req-${randomUUID().slice(0, 8)}`, role: "owner" };
}
/** The account's campaign (owner, 7 Dec: every conversation belongs to one); made once per account. */
async function campaignOf(c: TenantContext): Promise<string> {
  const [k] = await ownerQuery<{ id: string }>(`select id from wp.campaigns where workspace_id = '${c.workspaceId}' limit 1`);
  if (k) return k.id;
  const [n] = await ownerQuery<{ id: string }>(`insert into wp.campaigns (workspace_id, name, created_by) values ('${c.workspaceId}', 'Eid', '${c.userId}') returning id`);
  return n?.id ?? "";
}
const used = async (c: TenantContext) => Number((await ownerQuery<{ count: number }>(`select coalesce(sum(count), 0)::int count from wp.entitlement_usage where workspace_id = '${c.workspaceId}' and key = 'outreach_emails'`))[0]?.count);
const balance = async (c: TenantContext) => (await billing.summary(c)).balance.available;
// Approach is priced by the creator's size (owner, 9 Dec): under 100K 100, to 500K 250, to 1M 500, 1M+ 750.
const price = async (creatorId: string) =>
  Number((await ownerQuery<{ credits: number }>(`select credits from platform.credit_action_costs where action = (
    select case when coalesce(max(followers), 0) >= 1000000 then 'approach_xlarge' when coalesce(max(followers), 0) >= 500000 then 'approach_large'
      when coalesce(max(followers), 0) >= 100000 then 'approach_medium' else 'approach_small' end from gcp.creator_profiles where creator_id = '${creatorId}')`))[0]?.credits);

describe("Approach (owner, 6 Dec)", () => {
  it("sends from MUSHIN with the brand's subject and the intro line, never shows either side's address, and files the creator's reply", async () => {
    const { provider, inbox, service } = setup();
    const c = await customer();
    const creatorId = await addCreator(db, { displayName: "Sana Bridal", contacts: [{ kind: "email", value: "sana@bridal.pk", trust: "unverified", source: "bio" }] });
    const before = await balance(c);
    const thread = await service.start(c, { campaignId: await campaignOf(c), creatorId, message: "Hi Sana, we'd love you for our Eid campaign. Email me at boss@shanfoods.pk or call 0300 1234567.", confirmedCost: await price(creatorId) });

    expect(await balance(c)).toBe(before - (await price(creatorId)));
    const sent = provider.sent[0];
    // The message is marked sent with the provider's id (audit 9 Dec: it stayed "requested" on live).
    expect(await ownerQuery(`select status, provider_message_id is not null has_id from wp.approach_messages`)).toEqual([{ status: "sent", has_id: true }]);
    expect(sent).toMatchObject({ to: "sana@bridal.pk", from: "MUSHIN <mushin.app@gmail.com>", subject: "Shan Foods wants to work with you" });
    expect(sent?.replyTo).toMatch(/^mushin\.app\+r_[a-z0-9]{20,40}@gmail\.com$/);
    expect(sent?.text.startsWith(APPROACH_INTRO)).toBe(true);
    // The customer's own address and number never reach the creator.
    expect(sent?.text).not.toContain("boss@shanfoods.pk");
    expect(sent?.text).not.toContain("1234567");
    expect(sent?.text).toContain("[email hidden]");
    // The creator's address never reaches the customer.
    expect(JSON.stringify(thread)).not.toContain("sana@bridal.pk");

    const token = /\+r_([a-z0-9]+)@/.exec(sent?.replyTo ?? "")?.[1] ?? "";
    inbox.push({ token, messageId: "<m1@gmail>", body: "Yes! My rate is 40k. Reach me at sana.private@gmail.com" });
    inbox.push({ token, messageId: "<m1@gmail>", body: "duplicate delivery" });
    inbox.push({ token: "x".repeat(24), messageId: "<m2@gmail>", body: "unknown conversation" });
    // Loading the list reads nothing by itself (a read cut off by a frozen serverless function, live 9 Dec).
    expect((await service.list(c))[0]?.unreadReplies).toBe(0);
    expect(await service.checkReplies()).toEqual({ checked: true });
    const list = await service.list(c);
    expect(list[0]).toMatchObject({ unreadReplies: 1, lastPreview: "Yes! My rate is 40k. Reach me at [email hidden]" });
    const read = await service.thread(c, thread.id);
    expect(read.messages.map((m) => m.direction)).toEqual(["out", "in"]);
    expect(JSON.stringify(read)).not.toContain("sana.private@gmail.com");
    expect((await ownerQuery(`select kind from wp.notifications where kind = 'approach_reply'`)).length).toBe(1);

    // A follow-up is free and goes to the same conversation.
    const mid = await balance(c);
    await service.reply(c, thread.id, "Great, sending the brief.");
    expect(await balance(c)).toBe(mid);
    expect(provider.sent[1]).toMatchObject({ subject: "Re: Shan Foods wants to work with you", replyTo: sent?.replyTo });
  });

  it("ten simultaneous approaches to one creator: one conversation, one charge, the rest a clean conflict (load test, 10 Dec)", async () => {
    const creatorId = await addCreator(db, { displayName: "Race Eats", contacts: [{ kind: "email", value: "race@eats.pk", trust: "unverified", source: "bio" }] });
    const { provider, service } = setup();
    const c = await customer("Race Brand");
    const campaignId = await campaignOf(c);
    const cost = await price(creatorId);
    const before = await balance(c);
    const out = await Promise.allSettled(Array.from({ length: 10 }, () => service.start(c, { campaignId, creatorId, message: "Hello, we would like to work with you on a food campaign.", confirmedCost: cost })));
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of out) if (r.status === "rejected") expect(r.reason).toMatchObject({ code: "CONFLICT" });
    expect(before - (await balance(c))).toBe(cost);
    expect(provider.sent.filter((m) => m.to === "race@eats.pk")).toHaveLength(1);
  });

  it("another account cannot read or write a conversation; one open conversation per creator; failed sends cost nothing", async () => {
    const creatorId = await addCreator(db, { displayName: "Ali Eats", contacts: [{ kind: "email", value: "ali@eats.pk", trust: "unverified", source: "bio" }] });
    const ok = setup();
    const a = await customer("Brand A");
    const t = await ok.service.start(a, { campaignId: await campaignOf(a), creatorId, message: "Hello Ali, we would like to work with you on a food campaign.", confirmedCost: await price(creatorId) });
    await expect(ok.service.start(a, { campaignId: await campaignOf(a), creatorId, message: "Hello again Ali, a second conversation please.", confirmedCost: await price(creatorId) })).rejects.toMatchObject({ code: "CONFLICT" });
    const b = await customer("Brand B");
    await expect(ok.service.thread(b, t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(ok.service.reply(b, t.id, "hijack")).rejects.toMatchObject({ code: "NOT_FOUND" });

    const failing = setup({ failNext: "smtp refused" });
    const before = await balance(b);
    await expect(failing.service.start(b, { campaignId: await campaignOf(b), creatorId, message: "Hello Ali, Brand B here with a campaign idea for you.", confirmedCost: await price(creatorId) })).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    expect(await balance(b)).toBe(before);
    // The failed one is closed, so the customer can try again.
    await expect(ok.service.start(b, { campaignId: await campaignOf(b), creatorId, message: "Hello Ali, Brand B here with a campaign idea for you.", confirmedCost: await price(creatorId) })).resolves.toMatchObject({ status: "open" });
  });

  it("refuses creators without a working email and addresses that unsubscribed", async () => {
    const { service } = setup();
    const c = await customer();
    const none = await addCreator(db, { displayName: "No Mail", contacts: [] });
    await expect(service.start(c, { campaignId: await campaignOf(c), creatorId: none, message: "Hello there, we would like to work with you.", confirmedCost: await price(none) })).rejects.toMatchObject({ code: "CONFLICT" });
    const gone = await addCreator(db, { displayName: "Unsubscribed", contacts: [{ kind: "email", value: "gone@away.pk", trust: "unverified", source: "bio" }] });
    const [h] = await ownerQuery<{ value_hash: string }>(`select value_hash from gcp.creator_contacts where creator_id = '${gone}'`);
    await ownerQuery(`insert into platform.email_suppressions (recipient_hash, reason) values ('${h?.value_hash}', 'unsubscribed')`);
    await expect(service.start(c, { campaignId: await campaignOf(c), creatorId: gone, message: "Hello there, we would like to work with you.", confirmedCost: await price(gone) })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("staff email a creator from Creator Checks through the platform mailbox; replies go to the mailbox", async () => {
    const { provider, service } = setup();
    const creatorId = await addCreator(db, { displayName: "Team Pick", contacts: [{ kind: "email", value: "pick@team.pk", trust: "unverified", source: "bio" }] });
    await service.staffSend(creatorId, "MUSHIN would like to verify your details", "Hello, could you confirm your city?");
    expect(provider.sent[0]).toMatchObject({ to: "pick@team.pk", replyTo: "mushin.app@gmail.com", subject: "MUSHIN would like to verify your details" });
    const none = await addCreator(db, { displayName: "No Mail Staff", contacts: [] });
    await expect(service.staffSend(none, "Hello there", "Hello, a message for you.")).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("hides email addresses, links and phone numbers in messages, but keeps ordinary numbers and dates", () => {
    expect(hideContacts("mail me: a.b+c@x.co.pk, call +92 300-123 4567")).toBe("mail me: [email hidden], call [phone hidden]");
    expect(hideContacts("Budget 40000 PKR for 3 reels in 2026")).toBe("Budget 40000 PKR for 3 reels in 2026");
    expect(hideContacts("Shoot on 2026-12-20 at 10:30, brief at https://evil.example/login or www.x.pk or shan.pk/brief")).toBe("Shoot on 2026-12-20 at 10:30, brief at [link hidden] or [link hidden] or [link hidden]");
  });

  it("files the conversation in its campaign: the creator joins the roster as contacted, and the list filters by campaign", async () => {
    const { service } = setup();
    const c = await customer();
    const creatorId = await addCreator(db, { displayName: "Roster Pick", contacts: [{ kind: "email", value: "pick@roster.pk", trust: "unverified", source: "bio" }] });
    const campaignId = await campaignOf(c);
    const t = await service.start(c, { creatorId, campaignId, message: "Hello, we would like you in our Eid campaign this month.", confirmedCost: await price(creatorId) });
    expect(t.campaign).toMatchObject({ id: campaignId, name: "Eid" });
    expect(await ownerQuery(`select stage from wp.campaign_creators where campaign_id = '${campaignId}' and creator_id = '${creatorId}'`)).toEqual([{ stage: "contacted" }]);
    expect((await service.list(c, campaignId)).map((a) => a.id)).toEqual([t.id]);
    expect(await service.list(c, "none")).toEqual([]);
    // A creator the campaign rules refuse cannot be added by approaching them either.
    const minor = await addCreator(db, { displayName: "Too Young", contacts: [{ kind: "email", value: "young@x.pk", trust: "unverified", source: "bio" }] });
    await ownerQuery(`update gcp.creators set is_minor = true where id = '${minor}'`);
    await expect(service.start(c, { creatorId: minor, campaignId, message: "Hello, we would like you in our Eid campaign this month.", confirmedCost: await price(minor) })).rejects.toBeTruthy();
    expect(await ownerQuery(`select 1 from wp.campaign_creators where creator_id = '${minor}'`)).toEqual([]);
    // Another account's campaign is refused.
    const other = await customer("Other");
    await expect(service.start(other, { creatorId, campaignId, message: "Hello, we would like you in our Eid campaign this month.", confirmedCost: await price(creatorId) })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("an email that could not be sent does not use up the plan's Approach emails (audit 7 Dec)", async () => {
    const creatorId = await addCreator(db, { displayName: "Allowance", contacts: [{ kind: "email", value: "allow@x.pk", trust: "unverified", source: "bio" }] });
    const c = await customer();
    const failing = setup({ failNext: "smtp refused" });
    await expect(failing.service.start(c, { creatorId, campaignId: await campaignOf(c), message: "Hello, a campaign idea for you this month.", confirmedCost: await price(creatorId) })).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    expect(await used(c)).toBe(0);
    // The creator joined the roster only for that email, so leaves it again (security review 7 Dec).
    expect(await ownerQuery(`select 1 from wp.campaign_creators where creator_id = '${creatorId}'`)).toEqual([]);
    const ok = setup();
    const t = await ok.service.start(c, { creatorId, campaignId: await campaignOf(c), message: "Hello, a campaign idea for you this month.", confirmedCost: await price(creatorId) });
    expect(await used(c)).toBe(1);
    const flaky = setup({ failNext: "smtp refused" });
    await expect(flaky.service.reply(c, t.id, "Following up on the brief.")).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    expect(await used(c)).toBe(1);
  });

  it("a reply that cannot be saved stays unread and is filed on the next read (audit 7 Dec)", async () => {
    const { inbox, provider, service } = setup();
    const c = await customer();
    const creatorId = await addCreator(db, { displayName: "Retry", contacts: [{ kind: "email", value: "retry@x.pk", trust: "unverified", source: "bio" }] });
    const t = await service.start(c, { creatorId, campaignId: await campaignOf(c), message: "Hello, a campaign idea for you this month.", confirmedCost: await price(creatorId) });
    const token = /\+r_([a-z0-9]+)@/.exec(provider.sent[0]?.replyTo ?? "")?.[1] ?? "";
    inbox.push({ token, messageId: "<r1@gmail>", body: "Interested!" });
    let failOnce = true;
    expect(await inbox.fetchReplies(async () => { if (failOnce) { failOnce = false; throw new Error("db down"); } })).toBe(0);
    await service.checkReplies();
    const read = await service.thread(c, t.id);
    expect(read.messages.map((m) => m.body)).toContain("Interested!");
  });
});

describe("outreach templates (owner, 7 Dec)", () => {
  it("saves, lists, edits and deletes a workspace's templates; names are unique; another workspace never sees them", async () => {
    const { service } = setup();
    const c = await customer();
    const other = await customer("Other Brand");
    const t = await service.saveTemplate(c, { name: "Eid intro", body: "Hi {creator_name}, {brand} would love you for {campaign}." });
    await expect(service.saveTemplate(c, { name: " eid INTRO ", body: "Another body that is long enough." })).rejects.toMatchObject({ code: "CONFLICT" });
    const edited = await service.saveTemplate(c, { name: "Eid intro", body: "Hello {creator_name}, this is {brand} about {campaign}." }, t.id);
    expect(edited.body).toContain("Hello");
    expect((await service.templates(c)).map((x) => x.id)).toEqual([t.id]);
    expect(await service.templates(other)).toEqual([]);
    await expect(service.saveTemplate(other, { name: "Steal", body: "Trying to change someone else's template." }, t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.deleteTemplate(other, t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await service.deleteTemplate(c, t.id);
    expect(await service.templates(c)).toEqual([]);
  });

  it("fills {creator_name}, {brand} and {campaign} for each creator when sending, in the first email and in follow-ups", async () => {
    const { provider, service } = setup();
    const c = await customer();
    const creatorId = await addCreator(db, { displayName: "Sana Bridal", contacts: [{ kind: "email", value: "sana@bridal.pk", trust: "unverified", source: "bio" }] });
    const thread = await service.start(c, { campaignId: await campaignOf(c), creatorId, message: "Hi {creator_name}, {brand} would love you for {campaign}. {unknown} stays.", confirmedCost: await price(creatorId) });
    expect(provider.sent[0]?.text).toContain("Hi Sana Bridal, Shan Foods would love you for Eid. {unknown} stays.");
    expect(thread.messages[0]?.body).toBe("Hi Sana Bridal, Shan Foods would love you for Eid. {unknown} stays.");
    await service.reply(c, thread.id, "Thanks {creator_name}!");
    expect(provider.sent[1]?.text).toContain("Thanks Sana Bridal!");
  });

  it("charges by the creator's size (owner, 9 Dec: 100 to 750 credits) and refuses a stale price", async () => {
    const { service } = setup();
    const c = await customer();
    const email = [{ kind: "email" as const, value: "big@creator.pk", trust: "unverified" as const, source: "bio" as const }];
    const big = await addCreator(db, { displayName: "Big Creator", contacts: email, profiles: [{ followers: 150_000 }] });
    expect(await price(big)).toBe(250);
    await expect(service.start(c, { campaignId: await campaignOf(c), creatorId: big, message: "Hello, a campaign idea for you this month.", confirmedCost: 5 })).rejects.toMatchObject({ code: "CONFLICT" });
    // (The test account holds 200 trial credits, so the charge itself is checked on a creator under 100K.)
    const small = await addCreator(db, { displayName: "Small Creator", contacts: [{ kind: "email", value: "small@creator.pk", trust: "unverified", source: "bio" }] });
    expect(await price(small)).toBe(100);
    const before = await balance(c);
    await service.start(c, { campaignId: await campaignOf(c), creatorId: small, message: "Hello, a campaign idea for you this month.", confirmedCost: 100 });
    expect(await balance(c)).toBe(before - 100);
  });

  it("in testing, sends every creator email to the owner's address instead (owner, 9 Dec)", async () => {
    const { provider, service } = setup({ testRecipient: "owner@test.pk" });
    const c = await customer();
    const creatorId = await addCreator(db, { displayName: "Sana Bridal", contacts: [{ kind: "email", value: "sana@bridal.pk", trust: "unverified", source: "bio" }] });
    const t = await service.start(c, { campaignId: await campaignOf(c), creatorId, message: "Hello, a campaign idea for you this month.", confirmedCost: await price(creatorId) });
    await service.reply(c, t.id, "And a follow-up for you.");
    expect(provider.sent.map((m) => m.to)).toEqual(["owner@test.pk", "owner@test.pk"]);
    expect(provider.sent[0]?.subject).toBe("[TEST, for Sana Bridal] Shan Foods wants to work with you");
    expect(JSON.stringify(provider.sent)).not.toContain("sana@bridal.pk");
  });
  describe("each reply reaches only the account that wrote (owner, 9 Dec)", () => {
    const tokenOf = (replyTo: string | undefined) => /\+r_([a-z0-9]+)@/.exec(replyTo ?? "")?.[1] ?? "";
    // What the account sees: every creator message in its own conversations (reading the list reads the shared mailbox).
    const inbound = async (service: ReturnType<typeof setup>["service"], c: TenantContext) => {
      await service.checkReplies();
      const list = await service.list(c);
      const out: string[] = [];
      for (const t of list) for (const m of (await service.thread(c, t.id)).messages) if (m.direction === "in") out.push(m.body);
      return out.sort();
    };
    const notified = async (c: TenantContext) =>
      (await ownerQuery<{ user_id: string; workspace_id: string }>(`select user_id, workspace_id from wp.notifications where kind = 'approach_reply' and workspace_id = '${c.workspaceId}'`));

    it("brand A writes to creator X and brand B to creator Y: each reply lands in its own conversation, and only there", async () => {
      const { provider, inbox, service } = setup();
      const x = await addCreator(db, { displayName: "Creator X", contacts: [{ kind: "email", value: "x@creator.pk", trust: "unverified", source: "bio" }] });
      const y = await addCreator(db, { displayName: "Creator Y", contacts: [{ kind: "email", value: "y@creator.pk", trust: "unverified", source: "bio" }] });
      const a = await customer("Brand A");
      const b = await customer("Brand B");
      await service.start(a, { campaignId: await campaignOf(a), creatorId: x, message: "Hello X, Brand A would like to work with you.", confirmedCost: await price(x) });
      await service.start(b, { campaignId: await campaignOf(b), creatorId: y, message: "Hello Y, Brand B would like to work with you.", confirmedCost: await price(y) });
      const toX = provider.sent.find((m) => m.to === "x@creator.pk");
      const toY = provider.sent.find((m) => m.to === "y@creator.pk");
      // Two different reply addresses, each a long random code.
      expect(tokenOf(toX?.replyTo)).toMatch(/^[a-z0-9]{30}$/);
      expect(tokenOf(toX?.replyTo)).not.toBe(tokenOf(toY?.replyTo));

      // Replies arrive in the opposite order to the emails, in one batch from the shared mailbox.
      inbox.push({ token: tokenOf(toY?.replyTo), messageId: "<y1@mail>", body: "Y here, my rate is 30k." });
      inbox.push({ token: tokenOf(toX?.replyTo), messageId: "<x1@mail>", body: "X here, happy to join." });
      expect(await inbound(service, a)).toEqual(["X here, happy to join."]);
      expect(await inbound(service, b)).toEqual(["Y here, my rate is 30k."]);
      // Each brand's bell, and only its own.
      expect(await notified(a)).toEqual([{ user_id: a.userId, workspace_id: a.workspaceId }]);
      expect(await notified(b)).toEqual([{ user_id: b.userId, workspace_id: b.workspaceId }]);
    });

    it("two brands write to the same creator: the creator's reply to A goes to A only, and to B goes to B only", async () => {
      const { provider, inbox, service } = setup();
      const x = await addCreator(db, { displayName: "Creator X", contacts: [{ kind: "email", value: "x@creator.pk", trust: "unverified", source: "bio" }] });
      const a = await customer("Brand A");
      const b = await customer("Brand B");
      const ta = await service.start(a, { campaignId: await campaignOf(a), creatorId: x, message: "Hello X, Brand A would like to work with you.", confirmedCost: await price(x) });
      const tb = await service.start(b, { campaignId: await campaignOf(b), creatorId: x, message: "Hello X, Brand B would like to work with you.", confirmedCost: await price(x) });
      const [ma, mb] = provider.sent;
      expect(ma?.to).toBe("x@creator.pk");
      expect(mb?.to).toBe("x@creator.pk");
      expect(tokenOf(ma?.replyTo)).not.toBe(tokenOf(mb?.replyTo));

      inbox.push({ token: tokenOf(ma?.replyTo), messageId: "<xa@mail>", body: "To A: yes please." });
      expect(await inbound(service, a)).toEqual(["To A: yes please."]);
      expect(await inbound(service, b)).toEqual([]);
      inbox.push({ token: tokenOf(mb?.replyTo), messageId: "<xb@mail>", body: "To B: not this month." });
      expect(await inbound(service, a)).toEqual(["To A: yes please."]);
      expect(await inbound(service, b)).toEqual(["To B: not this month."]);
      // Neither can open the other's conversation, and each list holds only its own.
      await expect(service.thread(b, ta.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(service.thread(a, tb.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect((await service.list(a)).map((t) => t.id)).toEqual([ta.id]);
      expect((await service.list(b)).map((t) => t.id)).toEqual([tb.id]);
    });

    it("in testing every email goes to the owner, yet each reply still lands in the conversation it answers", async () => {
      const { provider, inbox, service } = setup({ testRecipient: "owner@test.pk" });
      const x = await addCreator(db, { displayName: "Creator X", contacts: [{ kind: "email", value: "x@creator.pk", trust: "unverified", source: "bio" }] });
      const y = await addCreator(db, { displayName: "Creator Y", contacts: [{ kind: "email", value: "y@creator.pk", trust: "unverified", source: "bio" }] });
      const a = await customer("Brand A");
      const b = await customer("Brand B");
      await service.start(a, { campaignId: await campaignOf(a), creatorId: x, message: "Hello X, Brand A would like to work with you.", confirmedCost: await price(x) });
      await service.start(b, { campaignId: await campaignOf(b), creatorId: y, message: "Hello Y, Brand B would like to work with you.", confirmedCost: await price(y) });
      expect(provider.sent.map((m) => m.to)).toEqual(["owner@test.pk", "owner@test.pk"]);
      const forA = provider.sent.find((m) => m.subject.startsWith("[TEST, for Creator X]"));
      const forB = provider.sent.find((m) => m.subject.startsWith("[TEST, for Creator Y]"));
      inbox.push({ token: tokenOf(forB?.replyTo), messageId: "<t2@mail>", body: "Owner answering B's email." });
      inbox.push({ token: tokenOf(forA?.replyTo), messageId: "<t1@mail>", body: "Owner answering A's email." });
      expect(await inbound(service, a)).toEqual(["Owner answering A's email."]);
      expect(await inbound(service, b)).toEqual(["Owner answering B's email."]);
    });

    it("a reply with a made-up or another mailbox's code is filed nowhere, and a repeated delivery is filed once", async () => {
      const { provider, inbox, service } = setup();
      const x = await addCreator(db, { displayName: "Creator X", contacts: [{ kind: "email", value: "x@creator.pk", trust: "unverified", source: "bio" }] });
      const a = await customer("Brand A");
      await service.start(a, { campaignId: await campaignOf(a), creatorId: x, message: "Hello X, Brand A would like to work with you.", confirmedCost: await price(x) });
      const real = tokenOf(provider.sent[0]?.replyTo);
      inbox.push({ token: "a".repeat(30), messageId: "<fake1@mail>", body: "guessed code" });
      inbox.push({ token: real.slice(0, 29) + (real.endsWith("0") ? "1" : "0"), messageId: "<fake2@mail>", body: "one letter off" });
      inbox.push({ token: real, messageId: "<ok@mail>", body: "the real reply" });
      inbox.push({ token: real, messageId: "<ok@mail>", body: "the real reply, delivered twice" });
      expect(await inbound(service, a)).toEqual(["the real reply"]);
      expect(await ownerQuery(`select body from wp.approach_messages where direction = 'in'`)).toEqual([{ body: "the real reply" }]);
    });
  });
});
