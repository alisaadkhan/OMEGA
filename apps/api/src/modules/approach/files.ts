import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { APPROACH_MAX_FILE_BYTES, APPROACH_MAX_FILES, type ApproachFile } from "@mushin/contracts";
import { AppError, type TenantContext } from "@mushin/core";
import type { Db, TenantTx } from "@mushin/db";
import type { EmailAttachment, ObjectStorage } from "@mushin/integrations";
import { ATTACHMENT_TYPES, basicScanner, EXTENSIONS, sniffType, type AttachmentScanner, type AttachmentType } from "../support/attachments";

/**
 * Approach attachments (owner, 9 Dec; migration 0137). The same checks as support attachments: the browser uploads
 * straight to the private bucket through a short-lived link (serverless body limits refuse 5 MB through the API), then
 * MUSHIN downloads the object, checks its real type from its first bytes and scans it; only a clean file can be sent.
 * An email carries at most 3 files and 5 MB in all. A file no email uses is removed a day after upload.
 */
export const APPROACH_FILE_BUCKET = "approach-attachments";
export const UNUSED_FILE_HOURS = 24;

type Row = { id: string; workspace_id: string; file_name: string; content_type: AttachmentType; size_bytes: number | null; storage_key: string; status: "pending" | "clean" | "rejected" };
const toApi = (r: Row): ApproachFile => ({ id: r.id, fileName: r.file_name, contentType: r.content_type, sizeBytes: r.size_bytes });

export function createApproachFiles(deps: { db: Db; storage: ObjectStorage | null; scanner?: AttachmentScanner }) {
  const scan = deps.scanner ?? basicScanner;
  const storage = (): ObjectStorage => {
    if (!deps.storage) throw new AppError("PROVIDER_UNAVAILABLE", "File storage is not configured, so attachments are unavailable right now.");
    return deps.storage;
  };
  async function row(ctx: TenantContext, id: string): Promise<Row> {
    const [r] = await deps.db.withWorkspace(ctx.workspaceId, (tx) => tx.execute<Row>(sql`select * from wp.approach_files where id = ${id} and workspace_id = ${ctx.workspaceId}`));
    if (!r) throw new AppError("NOT_FOUND", "File not found");
    return r;
  }

  return {
    available: () => deps.storage !== null,

    /** Step 1: checks name, type and size, records the file and returns a short-lived upload link. */
    async request(ctx: TenantContext, body: { fileName: string; contentType: string; sizeBytes: number }): Promise<{ file: ApproachFile; uploadUrl: string }> {
      const type = ATTACHMENT_TYPES.find((t) => t === body.contentType);
      if (!type) throw new AppError("VALIDATION_FAILED", "Only JPG, PNG, WebP or PDF files can be attached.", { reason: "type_not_allowed" });
      if (!EXTENSIONS[type].test(body.fileName)) throw new AppError("VALIDATION_FAILED", "The file name does not match its type.", { reason: "extension_mismatch" });
      if (!Number.isInteger(body.sizeBytes) || body.sizeBytes < 1 || body.sizeBytes > APPROACH_MAX_FILE_BYTES) throw new AppError("VALIDATION_FAILED", "Files can be at most 5 MB.", { reason: "too_large" });
      const id = randomUUID();
      const key = `${ctx.workspaceId}/${id}`;
      const fileName = body.fileName.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 160);
      const [r] = await deps.db.withWorkspace(ctx.workspaceId, (tx) =>
        tx.execute<Row>(sql`
          insert into wp.approach_files (id, workspace_id, uploaded_by, file_name, content_type, storage_key)
          values (${id}, ${ctx.workspaceId}, ${ctx.userId}, ${fileName}, ${type}, ${key}) returning *`),
      );
      // The storage service itself refuses larger files and other types on upload.
      await storage().ensureBucket(APPROACH_FILE_BUCKET, { public: false, fileSizeLimit: APPROACH_MAX_FILE_BYTES, allowedMimeTypes: [...ATTACHMENT_TYPES] });
      return { file: toApi(r as Row), uploadUrl: await storage().signedUploadUrl(APPROACH_FILE_BUCKET, key) };
    },

    /** Step 2: checks what was actually uploaded; only a clean file can be sent. */
    async complete(ctx: TenantContext, id: string): Promise<ApproachFile> {
      const r = await row(ctx, id);
      if (r.status === "clean") return toApi(r);
      if (r.status === "rejected") throw new AppError("VALIDATION_FAILED", "This file was not accepted.", { reason: "rejected" });
      const bytes = await storage().get(APPROACH_FILE_BUCKET, r.storage_key, { maxBytes: APPROACH_MAX_FILE_BYTES });
      let verdict: { clean: boolean; detail: string };
      if (!bytes) verdict = { clean: false, detail: "Nothing was uploaded" };
      else if (bytes.length > APPROACH_MAX_FILE_BYTES) verdict = { clean: false, detail: "Larger than 5 MB" };
      else if (sniffType(bytes) !== r.content_type) verdict = { clean: false, detail: "The file's contents are not the declared type" };
      else verdict = await scan(bytes, r.content_type);
      if (!verdict.clean && bytes) await storage().remove(APPROACH_FILE_BUCKET, [r.storage_key]);
      const [u] = await deps.db.withWorkspace(ctx.workspaceId, (tx) =>
        tx.execute<Row>(sql`update wp.approach_files set status = ${verdict.clean ? "clean" : "rejected"}, size_bytes = ${bytes && bytes.length <= APPROACH_MAX_FILE_BYTES ? bytes.length : null}, scan_detail = ${verdict.detail}, checked_at = now() where id = ${id} returning *`),
      );
      if (!verdict.clean) throw new AppError("VALIDATION_FAILED", `This file was not accepted: ${verdict.detail}.`, { reason: "rejected" });
      return toApi(u as Row);
    },

    /** A one-minute link that downloads a clean file of this workspace. */
    async downloadUrl(ctx: TenantContext, id: string): Promise<{ url: string; expiresInSeconds: number }> {
      const r = await row(ctx, id);
      if (r.status !== "clean") throw new AppError("NOT_FOUND", "File not found");
      return { url: await storage().signedDownloadUrl(APPROACH_FILE_BUCKET, r.storage_key, 60, r.file_name), expiresInSeconds: 60 };
    },

    /**
     * The files an email names, inside the sending transaction: this workspace's, checked clean, at most 3 and 5 MB in
     * all. Anything else (another account's id, an unchecked or refused file) is refused as a whole.
     */
    async forEmail(tx: TenantTx, ctx: TenantContext, ids: readonly string[]): Promise<Row[]> {
      const unique = [...new Set(ids)];
      if (unique.length === 0) return [];
      if (!deps.storage) throw new AppError("PROVIDER_UNAVAILABLE", "File storage is not configured, so attachments are unavailable right now.");
      if (unique.length > APPROACH_MAX_FILES) throw new AppError("VALIDATION_FAILED", `Attach at most ${APPROACH_MAX_FILES} files.`, { reason: "too_many_files" });
      const rows = [...(await tx.execute<Row>(sql`
        select * from wp.approach_files where workspace_id = ${ctx.workspaceId} and status = 'clean'
          and id in (select jsonb_array_elements_text(${JSON.stringify(unique)}::jsonb)::uuid)`))];
      if (rows.length !== unique.length) throw new AppError("VALIDATION_FAILED", "An attached file is missing or was not accepted. Attach it again.", { reason: "file_unavailable" });
      const total = rows.reduce((n, r) => n + (r.size_bytes ?? 0), 0);
      if (total > APPROACH_MAX_FILE_BYTES) throw new AppError("VALIDATION_FAILED", "Attachments can be at most 5 MB in all.", { reason: "too_large" });
      return unique.map((id) => rows.find((r) => r.id === id) as Row);
    },

    /** Links an email to its files (same transaction as the message). */
    async link(tx: TenantTx, ctx: TenantContext, messageId: string, files: readonly Row[]): Promise<void> {
      for (const f of files) await tx.execute(sql`insert into wp.approach_message_files (message_id, file_id, workspace_id) values (${messageId}, ${f.id}, ${ctx.workspaceId})`);
    },

    /** The files' bytes for the email; a file gone from storage stops the send (nothing is charged). */
    async contents(files: readonly Row[]): Promise<EmailAttachment[]> {
      const out: EmailAttachment[] = [];
      for (const f of files) {
        const bytes = await storage().get(APPROACH_FILE_BUCKET, f.storage_key, { maxBytes: APPROACH_MAX_FILE_BYTES });
        if (!bytes || bytes.length > APPROACH_MAX_FILE_BYTES) throw new AppError("PROVIDER_UNAVAILABLE", "An attached file could not be read. Attach it again.", { reason: "file_unreadable" });
        out.push({ fileName: f.file_name, contentType: f.content_type, content: bytes });
      }
      return out;
    },

    /** The files of each message, for the conversation view. */
    async ofMessages(tx: TenantTx, messageIds: readonly string[]): Promise<Map<string, ApproachFile[]>> {
      const out = new Map<string, ApproachFile[]>();
      if (messageIds.length === 0) return out;
      const rows = await tx.execute<Row & { message_id: string }>(sql`
        select l.message_id, f.* from wp.approach_message_files l join wp.approach_files f on f.id = l.file_id
        where l.message_id in (select jsonb_array_elements_text(${JSON.stringify(messageIds)}::jsonb)::uuid) order by f.created_at`);
      for (const r of rows) out.set(r.message_id, [...(out.get(r.message_id) ?? []), toApi(r)]);
      return out;
    },

    /** Daily job: removes files no email uses a day after upload, then the stored objects of removed files. */
    async purgeUnused(): Promise<number> {
      const rows = [...(await deps.db.withSystem((tx) => tx.execute<{ id: string; workspace_id: string }>(sql`select * from platform.approach_files_unused(${UNUSED_FILE_HOURS}, 500)`)))];
      for (const ws of new Set(rows.map((r) => r.workspace_id))) {
        const ids = rows.filter((r) => r.workspace_id === ws).map((r) => r.id);
        await deps.db.withWorkspace(ws, (tx) => tx.execute(sql`delete from wp.approach_files where id in (select jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)`));
      }
      return rows.length;
    },
  };
}
export type ApproachFiles = ReturnType<typeof createApproachFiles>;
