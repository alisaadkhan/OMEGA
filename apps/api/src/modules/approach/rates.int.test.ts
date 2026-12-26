import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "@mushin/core";
import { createTestDatabase, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockEmailProvider, MockPayments, MockReplyInbox } from "@mushin/integrations";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { addCreator, addIndexedCreator, TEST_KEY } from "../creators/test-fixtures";
import { createApproachService, fileReplies } from "./service";

const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
const payments = new MockPayments({ webhookSecret: "s".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
beforeEach(async () => {
  await resetTables();
  await ownerQuery(`insert into staff.staff_users (id, email, name, password_hash, totp_secret_encrypted, role, can_read_creator_conversations)
    values ('00000000-0000-4000-8000-000000000001', 'alisaad75878@gmail.com', 'Test CEO', 'hash', 'encrypted', 'super_admin', true)`);
});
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
const ADMIN = "00000000-0000-4000-8000-000000000002";
/** Only creators customers can find in search are asked (owner, 10 Dec): put one in search. */
const inSearch = (id: string) => ownerQuery(`insert into gcp.creator_search_documents (creator_id, display_name, primary_handle, updated_epoch, search_text, search_vector, eligible, eligible_until_epoch, search_eligible)
  values ('${id}', 'x', 'x', 0, 'x', to_tsvector('x'), true, extract(epoch from now())::bigint + 86400, true)
  on conflict (creator_id) do update set eligible = true, eligible_until_epoch = excluded.eligible_until_epoch, search_eligible = true`);
const addListed = async (...a: Parameters<typeof addCreator>) => { const id = await addCreator(...a); await inSearch(id); return id; };

describe("rate questions (owner, 10 Dec)", () => {
  it("lists every searchable creator exactly once, including Not Sent, and drops creators outside the search gate", async () => {
    const { service } = setup();
    const notSent = await addIndexedCreator(db, { displayName: "Not Sent Creator" });
    const hidden = await addIndexedCreator(db, { displayName: "Hidden Creator" });
    await ownerQuery(`update gcp.creators set status = 'hidden' where id = '${hidden}'`);
    const suppressed = await addIndexedCreator(db, { displayName: "Suppressed Creator" });
    await ownerQuery(`insert into platform.email_suppressions (recipient_hash, reason) select value_hash, 'unsubscribed' from gcp.creator_contacts where creator_id = '${suppressed}'`);

    const { inquiries } = await service.rateInquiries(STAFF);
    expect(inquiries.map((q) => q.creatorId)).toEqual([notSent]);
    expect(inquiries[0]).toMatchObject({ inquiryId: null, status: "not_sent", sentAt: null, hasReply: false, reply: null });
  });

  it("previews and sends only the selected rate-question recipients", async () => {
    const { provider, service } = setup();
    const chosen = await addListed(db, { displayName: "Selected Creator", contacts: [{ kind: "email", value: "selected@x.pk", trust: "unverified", source: "bio" }] });
    await addListed(db, { displayName: "Unselected Creator", contacts: [{ kind: "email", value: "unselected@x.pk", trust: "unverified", source: "bio" }] });
    const input = { creatorIds: [chosen], subject: "Rates for {{name}}", messageTemplate: "Hi {{name}}, what are your {{platform}} rates?", includeRecentlyEmailed: false };
    const preview = await service.previewSelectedRateQuestions(input, STAFF);
    expect(preview).toMatchObject({ skippedIneligible: 0, skippedRecentlyEmailed: 0, recipients: [{ creatorId: chosen, subject: "Rates for Selected Creator" }] });
    expect(preview.recipients[0]?.message).toContain("Hi Selected Creator, what are your instagram rates?");
    expect((await service.sendSelectedRateQuestions(input, STAFF))).toMatchObject({ sent: 1, failed: 0, skippedIneligible: 0 });
    expect(provider.sent.map((m) => m.to)).toEqual(["selected@x.pk"]);
  });

  it("sends an explicit follow-up to an already-asked creator while preserving the reply token", async () => {
    const { provider, service } = setup();
    const creator = await addListed(db, { displayName: "Follow-up Creator", contacts: [{ kind: "email", value: "followup@x.pk", trust: "unverified", source: "bio" }] });
    const input = { creatorIds: [creator], subject: "Rates follow-up", messageTemplate: "Hi {{name}}, could you share your rate?", includeRecentlyEmailed: true };
    await service.sendSelectedRateQuestions(input, STAFF);
    const originalToken = tokenOf(provider.sent[0]?.replyTo);
    const preview = await service.previewSelectedRateQuestions({ ...input, includeAlreadyAsked: true }, STAFF);
    expect(preview.recipients).toHaveLength(1);
    expect((await service.sendSelectedRateQuestions({ ...input, includeAlreadyAsked: true }, STAFF))).toMatchObject({ sent: 1, failed: 0, skippedIneligible: 0 });
    expect(provider.sent).toHaveLength(2);
    expect(tokenOf(provider.sent[1]?.replyTo)).toBe(originalToken);
    expect(await ownerQuery(`select follow_up_count from platform.rate_inquiries where creator_id='${creator}'`)).toEqual([{ follow_up_count: 1 }]);
    expect(await ownerQuery(`select f.status from platform.rate_inquiry_followups f join platform.rate_inquiries q on q.id=f.inquiry_id where q.creator_id='${creator}'`)).toEqual([{ status: "sent" }]);
  });

  it("warns on recent catalogue mail but never asks again when a published price is already present", async () => {
    const { provider, service } = setup();
    const creator = await addListed(db, { displayName: "Recently Emailed", contacts: [{ kind: "email", value: "recent@x.pk", trust: "unverified", source: "bio" }] });
    await service.saveCreatorRate({ creatorId: creator, origin: "admin", service: "Short", amount: 10000, currency: "PKR", deliverables: "One short", terms: "", internalNotes: null, publicationStatus: "published", inquiryId: null }, STAFF);
    const catalogue = await service.previewRateCatalogue([creator], STAFF);
    await service.sendRateCatalogue(catalogue.map((p) => ({ creatorId: p.creatorId, snapshotHash: p.snapshotHash })), STAFF);
    const input = { creatorIds: [creator], subject: "Rates", messageTemplate: "Hi {{name}}, tell us your rate.", includeRecentlyEmailed: false };
    expect(await service.previewSelectedRateQuestions(input, STAFF)).toMatchObject({ recipients: [], skippedRecentlyEmailed: 1, skippedIneligible: 0 });
    expect(await service.previewSelectedRateQuestions({ ...input, includeRecentlyEmailed: true }, STAFF)).toMatchObject({ recipients: [], skippedRecentlyEmailed: 0, skippedIneligible: 1 });
    expect(provider.sent).toHaveLength(1);
  });

  it("Support is refused the rate catalogue with a 403, never a server error (staff E2E, 25 Dec)", async () => {
    const { service } = setup();
    const creator = await addListed(db, { displayName: "Support Rate Creator" });
    const SUPPORT = "00000000-0000-4000-8000-000000000009";
    await ownerQuery(`insert into staff.staff_users (id, email, name, password_hash, totp_secret_encrypted, role) values ('${SUPPORT}', 'support-rates@mushin.pk', 'Support', 'hash', 'encrypted', 'support')`);
    await expect(service.creatorRates(creator, SUPPORT)).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Stage 4 role matrix (26 Dec): every other rate read refused Support with a 500. The routes now refuse Support
    // first (catalogue.rates.*); the service keeps a database refusal a 403 as well.
    await expect(service.rateInquiries(SUPPORT)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.rateTargets(SUPPORT)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.creatorRateHistory(creator, SUPPORT)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.previewRateCatalogue([creator], SUPPORT)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("preserves flexible rate range labels with the numeric amount", async () => {
    const { service } = setup();
    const creator = await addListed(db, { displayName: "Range Rate Creator" });
    await service.saveCreatorRate({ creatorId: creator, origin: "admin", service: "Short", amount: 100000, amountLabel: "100k–250k", currency: "PKR", deliverables: "One short video", terms: "", internalNotes: null, publicationStatus: "published", inquiryId: null }, STAFF);
    expect(await service.creatorRates(creator, STAFF)).toMatchObject([{ amount: 100000, amountLabel: "100k–250k" }]);
  });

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
    const { inquiries: list } = await service.rateInquiries(STAFF);
    expect(list.map((q) => q.status).sort()).toEqual(["sent", "sent"]);
    expect(list.find((q) => q.creatorId === two)).toBeUndefined();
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
    const { inquiries: list } = await service.rateInquiries(STAFF);
    expect(list.find((q) => q.creatorId === a)).toMatchObject({ status: "replied", reply: "My rate is 30,000 PKR per reel." });
    expect(list.find((q) => q.creatorId === b)).toMatchObject({ status: "sent", reply: null });
    expect(await ownerQuery(`select count(*)::int n from wp.approach_messages`)).toEqual([{ n: 0 }]);
  });

  it("notifies only the CEO once for a creator reply without copying reply contents into the alert", async () => {
    const { provider, inbox, service } = setup();
    await addListed(db, { displayName: "Alerted Creator", contacts: [{ kind: "email", value: "alerted@x.pk", trust: "unverified", source: "bio" }] });
    await service.sendRateQuestions();
    const token = tokenOf(provider.sent[0]?.replyTo);
    inbox.push({ token, messageId: "<alert-once@mail>", body: "Private rate details", from: "creator@example.test" });
    inbox.push({ token, messageId: "<alert-once@mail>", body: "Private rate details", from: "creator@example.test" });
    await fileReplies(db, inbox, TEST_KEY);
    const rows = await ownerQuery<{ n: number; emails: number; body: string }>(`select count(*)::int n,
      (select count(*)::int from staff.notification_emails e join staff.notifications x on x.id = e.notification_id where x.kind = 'creator_reply') emails,
      max(body) body from staff.notifications where kind = 'creator_reply'`);
    expect(rows[0]).toEqual({ n: 1, emails: 1, body: "Alerted Creator replied to a rate or catalogue email." });
  });

  it("keeps rate reply text behind the explicit CEO database flag", async () => {
    const { provider, inbox, service } = setup();
    const creator = await addListed(db, { displayName: "Ayesha", contacts: [{ kind: "email", value: "a@x.pk", trust: "unverified", source: "bio" }] });
    await service.sendRateQuestions();
    inbox.push({ token: tokenOf(provider.sent[0]?.replyTo), messageId: "<ceo-only@mail>", body: "My fee is confidential." });
    await fileReplies(db, inbox);
    await ownerQuery(`insert into staff.staff_users (id, email, name, password_hash, totp_secret_encrypted, role)
      values ('${ADMIN}', 'admin@test.mushin.pk', 'Test Admin', 'hash', 'encrypted', 'admin')`);

    const adminView = await service.rateInquiries(ADMIN);
    expect(adminView.canReadReplies).toBe(false);
    expect(adminView.inquiries.find((q) => q.creatorId === creator)).toMatchObject({ hasReply: true, reply: null });
    const ceoView = await service.rateInquiries(STAFF);
    expect(ceoView.inquiries.find((q) => q.creatorId === creator)?.reply).toBe("My fee is confidential.");
  });

  it("keeps administrator rate history and the exact catalogue email snapshot", async () => {
    const { service, provider } = setup();
    const creator = await addListed(db, { displayName: "Snapshot Creator", contacts: [{ kind: "email", value: "snapshot@x.pk", trust: "unverified", source: "bio" }] });
    await service.saveCreatorRate({ creatorId: creator, origin: "admin", service: "Video", amount: 25000, currency: "PKR",
      deliverables: "One 30-second integration", terms: "Usage rights excluded", internalNotes: "Owner-approved test rate", publicationStatus: "published", inquiryId: null }, STAFF);
    await service.sendRateQuestions();
    const [inquiry] = await ownerQuery<{ id: string }>(`select id from platform.rate_inquiries where creator_id = '${creator}'`);
    if (!inquiry) throw new Error("Expected a rate inquiry for the creator submission");
    await ownerQuery(`update platform.rate_inquiries set status = 'replied' where id = '${inquiry.id}'`);
    await service.saveCreatorRate({ creatorId: creator, origin: "creator", service: "Story", amount: 12000, currency: "PKR",
      deliverables: "One story set", terms: "Creator quote", internalNotes: null, publicationStatus: "draft", inquiryId: inquiry.id }, STAFF);

    const rates = await service.creatorRates(creator, STAFF);
    expect(new Set(rates.map((rate) => rate.origin))).toEqual(new Set(["admin", "creator"]));
    expect(rates.find((rate) => rate.origin === "creator")).toMatchObject({ amount: 12000, origin: "creator", publicationStatus: "draft" });
    const provenance = await ownerQuery<{ origin: string; no_internal_notes: boolean; has_submission_time: boolean }>(
      `select origin, internal_notes is null as no_internal_notes, creator_submitted_at is not null as has_submission_time
       from platform.creator_rates where creator_id = '${creator}'`,
    );
    expect(provenance).toEqual(expect.arrayContaining([
      { origin: "admin", no_internal_notes: false, has_submission_time: false },
      { origin: "creator", no_internal_notes: true, has_submission_time: true },
    ]));
    const history = await service.creatorRateHistory(creator, STAFF);
    expect(history).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "insert", snapshot: expect.objectContaining({ origin: "admin", amount: 25000, internal_notes: "Owner-approved test rate" }), actorStaffId: STAFF }),
      expect.objectContaining({ action: "insert", snapshot: expect.objectContaining({ origin: "creator", amount: 12000, internal_notes: null }), actorStaffId: STAFF }),
    ]));

    const [preview] = await service.previewRateCatalogue([creator], STAFF);
    if (!preview) throw new Error("Expected a rate catalogue preview");
    expect(preview?.body).toContain("Video: PKR 25,000");
    expect(preview?.body).toContain("One 30-second integration");
    const sent = await service.sendRateCatalogue([{ creatorId: creator, snapshotHash: preview.snapshotHash }], STAFF);
    expect(sent).toEqual({ sent: 1, failed: 0, stale: [] });
    expect(provider.sent.at(-1)).toMatchObject({ to: "snapshot@x.pk", text: preview?.body });

    const snapshots = await service.rateCatalogueSends(creator, STAFF);
    expect(snapshots[0]).toMatchObject({ status: "sent", subject: preview?.subject, body: preview?.body, ratesSnapshot: preview?.rates });
    const adminRate = rates.find((rate) => rate.origin === "admin");
    if (!adminRate) throw new Error("Expected the administrator rate to remain separately addressable");
    await service.saveCreatorRate({ id: adminRate.id, creatorId: creator, origin: "admin", service: adminRate.service, amount: 30000, currency: adminRate.currency,
      deliverables: adminRate.deliverables, terms: adminRate.terms, internalNotes: "Updated after send", publicationStatus: adminRate.publicationStatus, inquiryId: null }, STAFF);
    const sentAgain = await service.rateCatalogueSends(creator, STAFF);
    expect(sentAgain[0]).toMatchObject({ subject: preview?.subject, body: preview?.body, ratesSnapshot: preview?.rates });
    const adminId = "00000000-0000-4000-8000-000000000002";
    await ownerQuery(`insert into staff.staff_users (id, email, name, password_hash, totp_secret_encrypted, role)
      values ('${adminId}', 'snapshot-admin@test.mushin.pk', 'Snapshot Admin', 'hash', 'encrypted', 'admin')`);
    await expect(service.rateCatalogueSends(creator, adminId)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("atomically claims each eligible creator once across concurrent outreach batches", async () => {
    const creator = await addListed(db, { displayName: "Claim Once", contacts: [{ kind: "email", value: "claim@x.pk", trust: "unverified", source: "bio" }] });
    const [tokenA, tokenB] = ["a".repeat(32), "b".repeat(32)];
    const [batchA, batchB] = await Promise.all([
      ownerQuery<{ creator_id: string; reply_token: string }>(`select * from platform.rate_inquiry_claim(1, array['${tokenA}'])`),
      ownerQuery<{ creator_id: string; reply_token: string }>(`select * from platform.rate_inquiry_claim(1, array['${tokenB}'])`),
    ]);
    const claimed = [...batchA, ...batchB];
    expect(claimed).toHaveLength(1);
    expect(claimed[0]?.creator_id).toBe(creator);
    expect(await ownerQuery(`select * from platform.rate_inquiry_claim(1, array['${"c".repeat(32)}'])`)).toEqual([]);
    expect(await ownerQuery(`select creator_id from platform.rate_inquiries where creator_id = '${creator}'`)).toHaveLength(1);
  });

  it("staff set the price; it shows on the creator; clearing removes it; an unknown creator is refused", async () => {
    const { provider, inbox, service } = setup();
    const a = await addListed(db, { displayName: "Ayesha", contacts: [{ kind: "email", value: "a@x.pk", trust: "unverified", source: "bio" }] });
    await service.sendRateQuestions();
    inbox.push({ token: tokenOf(provider.sent[0]?.replyTo), messageId: "<a1@mail>", body: "25k" });
    await fileReplies(db, inbox);
    await service.setCreatorRate(a, 25000, STAFF);
    expect(await ownerQuery(`select rate_per_video_pkr pkr from gcp.creators where id = '${a}'`)).toEqual([{ pkr: 25000 }]);
    expect((await service.rateInquiries(STAFF)).inquiries[0]).toMatchObject({ status: "priced", ratePerVideoPkr: 25000 });
    await service.setCreatorRate(a, null, STAFF);
    expect((await service.rateInquiries(STAFF)).inquiries[0]).toMatchObject({ status: "replied", ratePerVideoPkr: null });
    await expect(service.setCreatorRate("00000000-0000-4000-8000-0000000000ff", 1000, STAFF)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a send that fails is marked, costs nothing, and is asked again after 'try failed again'; test mode redirects to the owner", async () => {
    const { provider, service } = setup({ failNext: "rate-question:", testRecipient: "owner@test.pk" });
    await addListed(db, { displayName: "Ayesha", contacts: [{ kind: "email", value: "a@x.pk", trust: "unverified", source: "bio" }] });
    provider.failNext = "boom";
    expect(await service.sendRateQuestions()).toEqual({ sent: 0, failed: 1, remaining: 0 });
    expect((await service.rateInquiries(STAFF)).inquiries[0]?.status).toBe("failed");
    expect(await service.retryFailedRateQuestions()).toEqual({ reset: 1 });
    expect(await service.sendRateQuestions()).toEqual({ sent: 1, failed: 0, remaining: 0 });
    expect(provider.sent.at(-1)).toMatchObject({ to: "owner@test.pk", subject: "[TEST, for Ayesha] Quick question: your rate for one video" });
  });
});
