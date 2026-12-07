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

function setup(o: { failNext?: string } = {}) {
  const provider = new MockEmailProvider();
  if (o.failNext) provider.failNext = o.failNext;
  const inbox = new MockReplyInbox();
  const service = createApproachService({ db, billing, provider, mailbox: "mushin.app@gmail.com", from: "MUSHIN <mushin.app@gmail.com>", inbox, encryptionKey: TEST_KEY, unsubscribeKey: Buffer.alloc(32, 3), appUrl: "https://app.test", logger, inboxEveryMs: 0 });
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
const balance = async (c: TenantContext) => (await billing.summary(c)).balance.available;
const price = async () => Number((await ownerQuery<{ credits: number }>(`select credits from platform.credit_action_costs where action = 'reveal_contact'`))[0]?.credits);

describe("Approach (owner, 6 Dec)", () => {
  it("sends from MUSHIN with the brand's subject and the intro line, never shows either side's address, and files the creator's reply", async () => {
    const { provider, inbox, service } = setup();
    const c = await customer();
    const creatorId = await addCreator(db, { displayName: "Sana Bridal", contacts: [{ kind: "email", value: "sana@bridal.pk", trust: "unverified", source: "bio" }] });
    const before = await balance(c);
    const thread = await service.start(c, { creatorId, message: "Hi Sana, we'd love you for our Eid campaign. Email me at boss@shanfoods.pk or call 0300 1234567.", confirmedCost: await price() });

    expect(await balance(c)).toBe(before - (await price()));
    const sent = provider.sent[0];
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

  it("another account cannot read or write a conversation; one open conversation per creator; failed sends cost nothing", async () => {
    const creatorId = await addCreator(db, { displayName: "Ali Eats", contacts: [{ kind: "email", value: "ali@eats.pk", trust: "unverified", source: "bio" }] });
    const ok = setup();
    const a = await customer("Brand A");
    const t = await ok.service.start(a, { creatorId, message: "Hello Ali, we would like to work with you on a food campaign.", confirmedCost: await price() });
    await expect(ok.service.start(a, { creatorId, message: "Hello again Ali, a second conversation please.", confirmedCost: await price() })).rejects.toMatchObject({ code: "CONFLICT" });
    const b = await customer("Brand B");
    await expect(ok.service.thread(b, t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(ok.service.reply(b, t.id, "hijack")).rejects.toMatchObject({ code: "NOT_FOUND" });

    const failing = setup({ failNext: "smtp refused" });
    const before = await balance(b);
    await expect(failing.service.start(b, { creatorId, message: "Hello Ali, Brand B here with a campaign idea for you.", confirmedCost: await price() })).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    expect(await balance(b)).toBe(before);
    // The failed one is closed, so the customer can try again.
    await expect(ok.service.start(b, { creatorId, message: "Hello Ali, Brand B here with a campaign idea for you.", confirmedCost: await price() })).resolves.toMatchObject({ status: "open" });
  });

  it("refuses creators without a working email and addresses that unsubscribed", async () => {
    const { service } = setup();
    const c = await customer();
    const none = await addCreator(db, { displayName: "No Mail", contacts: [] });
    await expect(service.start(c, { creatorId: none, message: "Hello there, we would like to work with you.", confirmedCost: await price() })).rejects.toMatchObject({ code: "CONFLICT" });
    const gone = await addCreator(db, { displayName: "Unsubscribed", contacts: [{ kind: "email", value: "gone@away.pk", trust: "unverified", source: "bio" }] });
    const [h] = await ownerQuery<{ value_hash: string }>(`select value_hash from gcp.creator_contacts where creator_id = '${gone}'`);
    await ownerQuery(`insert into platform.email_suppressions (recipient_hash, reason) values ('${h?.value_hash}', 'unsubscribed')`);
    await expect(service.start(c, { creatorId: gone, message: "Hello there, we would like to work with you.", confirmedCost: await price() })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("staff email a creator from Creator Checks through the platform mailbox; replies go to the mailbox", async () => {
    const { provider, service } = setup();
    const creatorId = await addCreator(db, { displayName: "Team Pick", contacts: [{ kind: "email", value: "pick@team.pk", trust: "unverified", source: "bio" }] });
    await service.staffSend(creatorId, "MUSHIN would like to verify your details", "Hello, could you confirm your city?");
    expect(provider.sent[0]).toMatchObject({ to: "pick@team.pk", replyTo: "mushin.app@gmail.com", subject: "MUSHIN would like to verify your details" });
    const none = await addCreator(db, { displayName: "No Mail Staff", contacts: [] });
    await expect(service.staffSend(none, "Hello there", "Hello, a message for you.")).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("hides email addresses and phone numbers in messages, but keeps ordinary numbers", () => {
    expect(hideContacts("mail me: a.b+c@x.co.pk, call +92 300-123 4567")).toBe("mail me: [email hidden], call [phone hidden]");
    expect(hideContacts("Budget 40000 PKR for 3 reels in 2026")).toBe("Budget 40000 PKR for 3 reels in 2026");
  });
});
