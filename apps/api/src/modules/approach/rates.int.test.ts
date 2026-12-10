import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "@mushin/core";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockEmailProvider, MockPayments, MockReplyInbox } from "@mushin/integrations";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { addCreator, TEST_KEY } from "../creators/test-fixtures";
import { createApproachService, fileReplies } from "./service";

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
  const service = createApproachService({ db, billing, provider, mailbox: "mushin.app@gmail.com", from: "MUSHIN <mushin.app@gmail.com>", inbox, testRecipient: o.testRecipient ?? null, encryptionKey: TEST_KEY, unsubscribeKey: Buffer.alloc(32, 7), appUrl: "https://mushin.test", logger });
  return { provider, inbox, service };
}
const tokenOf = (replyTo: string | undefined) => /\+r_([a-z0-9]+)@/.exec(replyTo ?? "")?.[1] ?? "";
const STAFF = "00000000-0000-4000-8000-000000000001";
/** Only creators customers can find in search are asked (owner, 10 Dec): put one in search. */
const inSearch = (id: string) => ownerQuery(`insert into gcp.creator_search_documents (creator_id, display_name, primary_handle, updated_epoch, search_text, search_vector, eligible, eligible_until_epoch)
  values ('${id}', 'x', 'x', 0, 'x', to_tsvector('x'), true, extract(epoch from now())::bigint + 86400)
  on conflict (creator_id) do update set eligible = true, eligible_until_epoch = excluded.eligible_until_epoch`);
const addListed = async (...a: Parameters<typeof addCreator>) => { const id = await addCreator(...a); await inSearch(id); return id; };

describe("rate questions (owner, 10 Dec)", () => {
  it("asks each creator with a usable email once, in batches; skips no-email, dead-email and unsubscribed creators", async () => {
    const { provider, service } = setup();
    const a = await addListed(db, { displayName: "Ayesha Bakes", contacts: [{ kind: "email", value: "ayesha@bakes.pk", trust: "unverified", source: "bio" }] });
    await addListed(db, { displayName: "Bilal Tech", contacts: [{ kind: "email", value: "bilal@tech.pk", trust: "unverified", source: "bio" }] });
    await addListed(db, { displayName: "No Email" });
    await addCreator(db, { displayName: "Not In Search", contacts: [{ kind: "email", value: "hidden@x.pk", trust: "unverified", source: "bio" }] });
    const dead = await addListed(db, { displayName: "Dead Email", contacts: [{ kind: "email", value: "dead@x.pk", trust: "unverified", source: "bio" }] });
    await ownerQuery(`update gcp.creator_contacts set status = 'invalid' where creator_id = '${dead}'`);
    const gone = await addListed(db, { displayName: "Unsubscribed", contacts: [{ kind: "email", value: "gone@x.pk", trust: "unverified", source: "bio" }] });
    await ownerQuery(`insert into platform.email_suppressions (recipient_hash, reason) select value_hash, 'unsubscribed' from gcp.creator_contacts where creator_id = '${gone}'`);

    expect(await service.sendRateQuestions(1)).toEqual({ sent: 1, failed: 0, remaining: 1 });
    expect(await service.sendRateQuestions()).toEqual({ sent: 1, failed: 0, remaining: 0 });
    expect(await service.sendRateQuestions()).toEqual({ sent: 0, failed: 0, remaining: 0 });
    expect(provider.sent.map((m) => m.to).sort()).toEqual(["ayesha@bakes.pk", "bilal@tech.pk"]);
    // A creator whose chosen address is unsubscribed is never emailed, even if another of their emails is not.
    const two = await addListed(db, { displayName: "Two Emails", contacts: [{ kind: "email", value: "main@two.pk", trust: "verified", source: "bio" }, { kind: "email", value: "other@two.pk", trust: "unverified", source: "bio" }] });
    await ownerQuery(`insert into platform.email_suppressions (recipient_hash, reason) select value_hash, 'unsubscribed' from gcp.creator_contacts where creator_id = '${two}'
      and value_hash = (select value_hash from gcp.approach_recipient('${two}'))`);
    const before = provider.sent.length;
    await service.sendRateQuestions();
    expect(provider.sent.length).toBe(before);
    const toA = provider.sent.find((m) => m.to === "ayesha@bakes.pk");
    expect(toA?.subject).toBe("Quick question: your rate for one video");
    expect(toA?.text).toContain("Hi Ayesha Bakes,");
    expect(toA?.replyTo).toMatch(/^mushin\.app\+r_[a-z0-9]{30}@gmail\.com$/);
    expect(toA?.unsubscribeUrl).toContain("https://mushin.test/unsubscribe?t=");
    const list = await service.rateInquiries();
    expect(list.map((q) => q.status).sort()).toEqual(["failed", "sent", "sent"]);
    expect(list.find((q) => q.creatorId === two)?.status).toBe("failed");
    expect(list.find((q) => q.creatorId === a)?.ratePerVideoPkr).toBeNull();
  });

  it("files each creator's reply against that creator only, once, and keeps Approach conversations apart", async () => {
    const { provider, inbox, service } = setup();
    const a = await addListed(db, { displayName: "Ayesha", contacts: [{ kind: "email", value: "a@x.pk", trust: "unverified", source: "bio" }] });
    const b = await addListed(db, { displayName: "Bilal", contacts: [{ kind: "email", value: "b@x.pk", trust: "unverified", source: "bio" }] });
    await service.sendRateQuestions();
    const ta = tokenOf(provider.sent.find((m) => m.to === "a@x.pk")?.replyTo);
    inbox.push({ token: ta, messageId: "<a1@mail>", body: "My rate is 30,000 PKR per reel." });
    inbox.push({ token: ta, messageId: "<a1@mail>", body: "My rate is 30,000 PKR per reel." });
    inbox.push({ token: "z".repeat(30), messageId: "<x@mail>", body: "unknown" });
    await fileReplies(db, inbox);
    const list = await service.rateInquiries();
    expect(list.find((q) => q.creatorId === a)).toMatchObject({ status: "replied", reply: "My rate is 30,000 PKR per reel." });
    expect(list.find((q) => q.creatorId === b)).toMatchObject({ status: "sent", reply: null });
    expect(await ownerQuery(`select count(*)::int n from wp.approach_messages`)).toEqual([{ n: 0 }]);
  });

  it("staff set the price; it shows on the creator; clearing removes it; an unknown creator is refused", async () => {
    const { provider, inbox, service } = setup();
    const a = await addListed(db, { displayName: "Ayesha", contacts: [{ kind: "email", value: "a@x.pk", trust: "unverified", source: "bio" }] });
    await service.sendRateQuestions();
    inbox.push({ token: tokenOf(provider.sent[0]?.replyTo), messageId: "<a1@mail>", body: "25k" });
    await fileReplies(db, inbox);
    await service.setCreatorRate(a, 25000, STAFF);
    expect(await ownerQuery(`select rate_per_video_pkr pkr from gcp.creators where id = '${a}'`)).toEqual([{ pkr: 25000 }]);
    expect((await service.rateInquiries())[0]).toMatchObject({ status: "priced", ratePerVideoPkr: 25000 });
    await service.setCreatorRate(a, null, STAFF);
    expect((await service.rateInquiries())[0]).toMatchObject({ status: "replied", ratePerVideoPkr: null });
    await expect(service.setCreatorRate("00000000-0000-4000-8000-0000000000ff", 1000, STAFF)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a send that fails is marked, costs nothing, and is asked again after 'try failed again'; test mode redirects to the owner", async () => {
    const { provider, service } = setup({ failNext: "rate-question:", testRecipient: "owner@test.pk" });
    await addListed(db, { displayName: "Ayesha", contacts: [{ kind: "email", value: "a@x.pk", trust: "unverified", source: "bio" }] });
    provider.failNext = "boom";
    expect(await service.sendRateQuestions()).toEqual({ sent: 0, failed: 1, remaining: 0 });
    expect((await service.rateInquiries())[0]?.status).toBe("failed");
    expect(await service.retryFailedRateQuestions()).toEqual({ reset: 1 });
    expect(await service.sendRateQuestions()).toEqual({ sent: 1, failed: 0, remaining: 0 });
    expect(provider.sent.at(-1)).toMatchObject({ to: "owner@test.pk", subject: "[TEST, for Ayesha] Quick question: your rate for one video" });
  });
});
