import type { RemovalRequest, StaffRemovalRequest } from "@mushin/contracts";
import { AppError, decryptSecret, encryptSecret } from "@mushin/core";
import { writeOutbox, type Db, type SystemTx } from "@mushin/db";
import type { StaffPrincipal } from "../../staff/index";
import { cleanText } from "../enrichment/standardize";
import { findIdByCanonicalUrl } from "../repository";
import { maskContact, normalizeProfileUrl } from "../rules";
import { renderEmailHtml, type EmailProvider } from "@mushin/integrations";
import * as repo from "./repository";

type Audit = (tx: SystemTx, e: { staffId: string | null; action: string; metadata?: Record<string, unknown>; ip: string | null; requestId: string | null }) => Promise<void>;
type Meta = { ip: string | null; requestId: string | null };
/**
 * Who decided a removal request: a staff member in the console (hardware-key session), or the owner at the command line
 * (scripts/removal-review.ts, database credentials only the owner holds) while console actions are blocked (owner
 * decision 2026-10-15). Both write the same audit action; the command line also records the operator and the reason.
 */
export type RemovalActor = Pick<StaffPrincipal, "staffId"> | { ownerCli: { operator: string; reason: string } };
const actorStaffId = (a: RemovalActor): string | null => ("staffId" in a ? a.staffId : null);
const actorAudit = (a: RemovalActor): Record<string, unknown> => ("ownerCli" in a ? { channel: "owner-cli", operator: a.ownerCli.operator, reason: a.ownerCli.reason } : {});

/** Confirmation to the person who asked (owner's creator email designs, 6 Dec). Sent once the request is approved. */
export function removalDoneEmail(appUrl: string) {
  return {
    text: ["Hello,", "", "Your data removal request was processed: your public creator profile was removed from MUSHIN's catalogue.", "It will no longer appear in brand searches, shortlists or exports.", "", "If you have questions, reply to this email.", "", "MUSHIN"].join("\n"),
    html: renderEmailHtml({
      appUrl,
      badges: [{ text: "Data removal", tone: "info" }],
      heading: "Your data removal request was processed",
      paragraphs: [
        "Your public creator profile was removed from MUSHIN's discovery catalogue.",
        "It will no longer appear in brand searches, shortlists or exports.",
      ],
      button: { label: "Visit MUSHIN", url: appUrl },
      after: ["Questions? Reply to this email."],
      footer: { lines: ["You get this email because you asked MUSHIN to remove your profile."] },
    }),
  };
}

export function createRemovalService(deps: { db: Db; encryptionKey: Buffer; audit: Audit; mail?: { provider: EmailProvider | null; from: string; appUrl: string; onError?: (err: unknown) => void } }) {
  /** Spec §7 steps 1–2. Valid input always gets the same answer, so the form cannot reveal who is in MUSHIN. */
  async function submit(input: RemovalRequest): Promise<void> {
    if (input.website) return; // the bot trap: people never fill it
    const urls = [...new Set(input.urls.map((u) => normalizeProfileUrl(u)?.canonicalUrl).filter((u): u is string => u !== undefined))];
    if (urls.length === 0) throw new AppError("VALIDATION_FAILED", "Paste the link to your public Instagram, TikTok or YouTube profile.", { field: "urls" });
    const emailEncrypted = encryptSecret(input.email.trim().toLowerCase(), deps.encryptionKey);
    const reason = input.reason ? cleanText(input.reason, 500) || null : null;
    await deps.db.withSystem(async (tx) => {
      const byCreator = new Map<string | null, string[]>();
      for (const u of urls) {
        const id = await findIdByCanonicalUrl(tx, u);
        byCreator.set(id, [...(byCreator.get(id) ?? []), u]);
      }
      for (const [creatorId, list] of byCreator) {
        await repo.insertRequest(tx, { urls: list, creatorId, emailEncrypted, reason });
        if (creatorId) await repo.hideCreator(tx, creatorId);
      }
    });
  }

  async function list(status: "received" | "processed" | "rejected"): Promise<StaffRemovalRequest[]> {
    const rows = await deps.db.withSystem((tx) => repo.listRequests(tx, status));
    return rows.map(({ r, creator }) => {
      let emailMasked: string | null = null;
      if (r.requesterEmailEncrypted) emailMasked = maskContact("email", decryptSecret(r.requesterEmailEncrypted, deps.encryptionKey));
      return {
        id: r.id,
        urls: r.urls,
        creator: creator?.id ? { id: creator.id, displayName: creator.displayName, handle: creator.handle, platform: creator.platform } : null,
        emailMasked,
        reason: r.reason,
        status: r.status,
        staffNote: r.staffNote,
        createdAt: r.createdAt.toISOString(),
        processedAt: r.processedAt?.toISOString() ?? null,
      };
    });
  }

  async function open(tx: SystemTx, id: string): Promise<repo.RemovalRow> {
    const r = await repo.requestForUpdate(tx, id);
    if (!r) throw new AppError("NOT_FOUND", "Removal request not found");
    if (r.status !== "received") throw new AppError("CONFLICT", "This request was already handled");
    return r;
  }

  /** Approval erases the creator (worker, queue `erasure`). */
  async function approve(id: string, actor: RemovalActor, meta: Meta): Promise<void> {
    const requester = await deps.db.withSystem(async (tx) => {
      const r = await open(tx, id);
      await repo.finishRequest(tx, id, "processed", actorStaffId(actor), null);
      await writeOutbox(tx, { eventType: "erasure.creator_requested", aggregateType: "removal_request", aggregateId: id, workspaceId: null, payload: { removalRequestId: id }, requestId: meta.requestId });
      await deps.audit(tx, { staffId: actorStaffId(actor), action: "creators.removal.approved", metadata: { removalRequestId: id, creatorId: r.creatorId, ...actorAudit(actor) }, ip: meta.ip, requestId: meta.requestId });
      return r.requesterEmailEncrypted ? decryptSecret(r.requesterEmailEncrypted, deps.encryptionKey) : null;
    });
    const mail = deps.mail;
    if (requester && mail?.provider && !requester.endsWith("@mushin.internal")) {
      const m = removalDoneEmail(mail.appUrl);
      // Awaited (audit 7 Dec): on Vercel the function may stop as soon as the answer is sent.
      await mail.provider
        .send({ sendId: `removal-done:${id}`, from: mail.from, to: requester, subject: "Your data removal request was processed", text: m.text, html: m.html, unsubscribeUrl: mail.appUrl })
        .then((x) => { if (!x.ok) mail.onError?.(new Error(x.reason)); })
        .catch((err: unknown) => mail.onError?.(err));
    }
  }

  /** Rejecting restores the creator unless another open request still names them (Review Focus 5). */
  async function reject(id: string, note: string, actor: RemovalActor, meta: Meta): Promise<void> {
    await deps.db.withSystem(async (tx) => {
      const r = await open(tx, id);
      await repo.finishRequest(tx, id, "rejected", actorStaffId(actor), cleanText(note, 300));
      if (r.creatorId && (await repo.otherOpenRequests(tx, r.creatorId, id)) === 0) await repo.restoreCreator(tx, r.creatorId);
      await deps.audit(tx, { staffId: actorStaffId(actor), action: "creators.removal.rejected", metadata: { removalRequestId: id, creatorId: r.creatorId, ...actorAudit(actor) }, ip: meta.ip, requestId: meta.requestId });
    });
  }

  /**
   * Staff removal from the console (owner, 22 Nov): recorded as an already-approved removal request carrying the staff
   * member's reason (there is no outside requester), hidden at once, then erased like any approved request.
   */
  async function staffRemove(creatorId: string, actor: Pick<StaffPrincipal, "staffId">, reason: string, meta: Meta): Promise<string> {
    return deps.db.withSystem(async (tx) => {
      const urls = (await repo.profileUrls(tx, creatorId)).map((p) => p.canonicalUrl);
      const note = cleanText(reason, 500) || null;
      const id = await repo.insertRequest(tx, { urls, creatorId, emailEncrypted: encryptSecret("staff-removal@mushin.internal", deps.encryptionKey), reason: note });
      await repo.hideCreator(tx, creatorId);
      await repo.finishRequest(tx, id, "processed", actor.staffId, note);
      await writeOutbox(tx, { eventType: "erasure.creator_requested", aggregateType: "removal_request", aggregateId: id, workspaceId: null, payload: { removalRequestId: id }, requestId: meta.requestId });
      await deps.audit(tx, { staffId: actor.staffId, action: "creators.removal.staff_removed", metadata: { removalRequestId: id, creatorId, reason: note }, ip: meta.ip, requestId: meta.requestId });
      return id;
    });
  }

  return { submit, list, approve, reject, staffRemove };
}

export type RemovalService = ReturnType<typeof createRemovalService>;
