import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger, type TenantContext } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, givePlan, ownerQuery, resetTables } from "@mushin/db/testing";
import { MemoryStorage, MockEmailProvider, MockPayments, MockReplyInbox } from "@mushin/integrations";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { addCreator, TEST_KEY } from "../creators/test-fixtures";
import { APPROACH_FILE_BUCKET, createApproachFiles } from "./files";
import { createApproachService } from "./service";

const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
const payments = new MockPayments({ webhookSecret: "s".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
beforeEach(resetTables);
afterAll(() => db.close());

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF");
const PDF_JS = new TextEncoder().encode("%PDF-1.7\n1 0 obj << /OpenAction 2 0 R /JavaScript (app.alert(1)) >> endobj");
/** A real PNG signature followed by padding, `mb` megabytes in all. */
const bigPng = (mb: number) => {
  const b = new Uint8Array(Math.round(mb * 1024 * 1024));
  b.set(PNG);
  return b;
};

function setup() {
  const storage = new MemoryStorage();
  const files = createApproachFiles({ db, storage });
  const provider = new MockEmailProvider();
  const service = createApproachService({ db, billing, provider, mailbox: "mushinreplies@gmail.com", from: "MUSHIN <outreach@mail.mushiniq.com>", inbox: new MockReplyInbox(), encryptionKey: TEST_KEY, unsubscribeKey: Buffer.alloc(32, 3), appUrl: "https://app.test", logger, inboxEveryMs: 0, files });
  /** Uploads like the browser: ask for a link, put the bytes there, ask MUSHIN to check them. */
  const upload = async (c: TenantContext, fileName: string, contentType: string, bytes: Uint8Array) => {
    const r = await files.request(c, { fileName, contentType, sizeBytes: bytes.length });
    const key = r.uploadUrl.split(`${APPROACH_FILE_BUCKET}/`)[1] as string;
    await storage.put(APPROACH_FILE_BUCKET, key, bytes, contentType);
    return { id: r.file.id, key, check: () => files.complete(c, r.file.id) };
  };
  return { storage, files, provider, service, upload };
}
async function customer(name: string): Promise<TenantContext> {
  const ws = await createTestWorkspace();
  await ownerQuery(`update wp.workspaces set name = '${name}' where id = '${ws.workspaceId}'`);
  await db.withTenant(ws, (tx) => billing.startTrial(tx, ws.workspaceId));
  await givePlan(ws.workspaceId);
  return { ...ws, requestId: `req-${randomUUID().slice(0, 8)}`, role: "owner" };
}
async function campaignOf(c: TenantContext): Promise<string> {
  const [n] = await ownerQuery<{ id: string }>(`insert into wp.campaigns (workspace_id, name, created_by) values ('${c.workspaceId}', 'Eid', '${c.userId}') returning id`);
  return n?.id ?? "";
}
const price = async () => Number((await ownerQuery<{ credits: number }>(`select credits from platform.credit_action_costs where action = 'approach_small'`))[0]?.credits);
const creator = (name: string) => addCreator(db, { displayName: name, contacts: [{ kind: "email", value: `${name.toLowerCase().replace(/\s/g, "")}@creator.pk`, trust: "unverified", source: "bio" }] });
const balance = async (c: TenantContext) => (await billing.summary(c)).balance.available;

describe("Approach attachments (owner, 9 Dec: files with the email, no more than 5 MB)", () => {
  it("sends checked files with the first email and with follow-ups, and shows them in the conversation", async () => {
    const { provider, service, files, upload } = setup();
    const a = await customer("Brand A");
    const x = await creator("Creator X");
    const brief = await upload(a, "brief.pdf", "application/pdf", PDF);
    const photo = await upload(a, "product.png", "image/png", PNG);
    expect(await brief.check()).toMatchObject({ fileName: "brief.pdf", contentType: "application/pdf", sizeBytes: PDF.length });
    await photo.check();

    const t = await service.start(a, { campaignId: await campaignOf(a), creatorId: x, message: "Hello X, the brief and a product photo are attached.", confirmedCost: await price(), attachmentIds: [brief.id, photo.id] });
    expect(provider.sent[0]?.attachments?.map((f) => [f.fileName, f.contentType, f.content.length])).toEqual([["brief.pdf", "application/pdf", PDF.length], ["product.png", "image/png", PNG.length]]);
    expect(Buffer.from(provider.sent[0]?.attachments?.[0]?.content ?? []).equals(Buffer.from(PDF))).toBe(true);
    expect(t.messages[0]?.attachments.map((f) => f.fileName)).toEqual(["brief.pdf", "product.png"]);

    // A follow-up with the same brief; one without files sends none.
    await service.reply(a, t.id, "Sending the brief again.", [brief.id]);
    const after = await service.reply(a, t.id, "No files this time.");
    expect(provider.sent[1]?.attachments?.map((f) => f.fileName)).toEqual(["brief.pdf"]);
    expect(provider.sent[2]?.attachments).toBeUndefined();
    expect(after.messages.map((m) => m.attachments.length)).toEqual([2, 1, 0]);
    expect((await files.downloadUrl(a, brief.id)).url).toContain("download=brief.pdf");
  });

  it("the same file can go to several creators (one brief, many emails)", async () => {
    const { provider, service, upload } = setup();
    const a = await customer("Brand A");
    const brief = await upload(a, "brief.pdf", "application/pdf", PDF);
    await brief.check();
    const k = await campaignOf(a);
    for (const name of ["Creator X", "Creator Y"]) await service.start(a, { campaignId: k, creatorId: await creator(name), message: "Hello, our campaign brief is attached here.", confirmedCost: await price(), attachmentIds: [brief.id] });
    expect(provider.sent.map((m) => m.attachments?.[0]?.fileName)).toEqual(["brief.pdf", "brief.pdf"]);
  });

  it("refuses wrong types, fake contents, active PDFs and files over 5 MB before anything is sent", async () => {
    const { storage, files, upload } = setup();
    const a = await customer("Brand A");
    await expect(files.request(a, { fileName: "a.svg", contentType: "image/svg+xml", sizeBytes: 10 })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(files.request(a, { fileName: "a.exe", contentType: "application/pdf", sizeBytes: 10 })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(files.request(a, { fileName: "big.pdf", contentType: "application/pdf", sizeBytes: 5 * 1024 * 1024 + 1 })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    // Named a PNG, actually a web page: refused and the stored object deleted.
    const fake = await upload(a, "x.png", "image/png", new TextEncoder().encode("<html><script>alert(1)</script>"));
    await expect(fake.check()).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await storage.get(APPROACH_FILE_BUCKET, fake.key)).toBeNull();
    const js = await upload(a, "doc.pdf", "application/pdf", PDF_JS);
    await expect(js.check()).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    // Uploaded larger than declared and over 5 MB: refused.
    const r = await files.request(a, { fileName: "big.png", contentType: "image/png", sizeBytes: 100 });
    await storage.put(APPROACH_FILE_BUCKET, r.uploadUrl.split(`${APPROACH_FILE_BUCKET}/`)[1] as string, bigPng(5.5), "image/png");
    await expect(files.complete(a, r.file.id)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("an email takes at most 3 files and 5 MB in all, only checked files of its own account; a refused email costs nothing", async () => {
    const { provider, service, upload } = setup();
    const a = await customer("Brand A");
    const b = await customer("Brand B");
    const x = await creator("Creator X");
    const k = await campaignOf(a);
    const start = (ids: string[]) => service.start(a, { campaignId: k, creatorId: x, message: "Hello X, files are attached to this message.", confirmedCost: 0 + 0, attachmentIds: ids }).catch((e: unknown) => e);
    const two = [await upload(a, "a.png", "image/png", bigPng(2)), await upload(a, "b.png", "image/png", bigPng(2)), await upload(a, "c.png", "image/png", bigPng(2))];
    for (const f of two) await f.check();
    const small = [await upload(a, "1.png", "image/png", PNG), await upload(a, "2.png", "image/png", PNG), await upload(a, "3.png", "image/png", PNG), await upload(a, "4.png", "image/png", PNG)];
    for (const f of small) await f.check();
    const unchecked = await upload(a, "later.png", "image/png", PNG);
    const theirs = await upload(b, "theirs.pdf", "application/pdf", PDF);
    await theirs.check();
    const before = await balance(a);

    expect(await start(two.map((f) => f.id))).toMatchObject({ code: "VALIDATION_FAILED", message: "Attachments can be at most 5 MB in all." });
    expect(await start(small.map((f) => f.id))).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(await start([unchecked.id])).toMatchObject({ code: "VALIDATION_FAILED", message: expect.stringContaining("missing or was not accepted") });
    expect(await start([theirs.id])).toMatchObject({ code: "VALIDATION_FAILED", message: expect.stringContaining("missing or was not accepted") });
    expect(provider.sent).toEqual([]);
    expect(await balance(a)).toBe(before);
    expect(await ownerQuery(`select count(*)::int n from wp.approaches`)).toEqual([{ n: 0 }]);
  });

  it("another account cannot check, download or see a file", async () => {
    const { files, upload } = setup();
    const a = await customer("Brand A");
    const b = await customer("Brand B");
    const f = await upload(a, "brief.pdf", "application/pdf", PDF);
    await expect(files.complete(b, f.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await f.check();
    await expect(files.downloadUrl(b, f.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a file that has gone from storage stops the email: marked failed, nothing charged", async () => {
    const { storage, provider, service, upload } = setup();
    const a = await customer("Brand A");
    const f = await upload(a, "brief.pdf", "application/pdf", PDF);
    await f.check();
    await storage.remove(APPROACH_FILE_BUCKET, [f.key]);
    const before = await balance(a);
    await expect(service.start(a, { campaignId: await campaignOf(a), creatorId: await creator("Creator X"), message: "Hello X, the brief is attached to this one.", confirmedCost: await price(), attachmentIds: [f.id] })).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    expect(provider.sent).toEqual([]);
    expect(await balance(a)).toBe(before);
    expect(await ownerQuery(`select status from wp.approach_messages`)).toEqual([{ status: "failed" }]);
  });

  it("a file no email used is removed a day after upload (its stored copy queued too); a sent file stays", async () => {
    const { files, service, upload } = setup();
    const a = await customer("Brand A");
    const sent = await upload(a, "sent.pdf", "application/pdf", PDF);
    const unused = await upload(a, "unused.pdf", "application/pdf", PDF);
    const fresh = await upload(a, "fresh.pdf", "application/pdf", PDF);
    for (const f of [sent, unused, fresh]) await f.check();
    await service.start(a, { campaignId: await campaignOf(a), creatorId: await creator("Creator X"), message: "Hello X, the brief is attached to this one.", confirmedCost: await price(), attachmentIds: [sent.id] });
    await ownerQuery(`update wp.approach_files set created_at = now() - interval '2 days' where id in ('${sent.id}', '${unused.id}')`);

    expect(await files.purgeUnused()).toBe(1);
    expect((await ownerQuery<{ file_name: string }>(`select file_name from wp.approach_files order by file_name`)).map((r) => r.file_name)).toEqual(["fresh.pdf", "sent.pdf"]);
    expect(await ownerQuery(`select bucket, storage_key from platform.storage_deletions`)).toEqual([{ bucket: APPROACH_FILE_BUCKET, storage_key: unused.key }]);
  });
});
