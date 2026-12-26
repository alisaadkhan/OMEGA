import { createHash, randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import type { RateInquiry } from "@mushin/contracts";
import { AppError, decryptSecret, type Logger } from "@mushin/core";
import type { Db } from "@mushin/db";
import { replyAddress, type EmailProvider } from "@mushin/integrations";
import { creatorRateQuestionEmail } from "../../email/templates/creator-rate-question";
import { creatorTeamMessageEmail } from "../../email/templates/creator-team-message";

/** What rate questions need from the Approach setup (the same mailbox, sender and keys). */
export type RateQuestionDeps = { db: Db; provider: EmailProvider | null; mailbox: string | null; from: string; encryptionKey: Buffer; appUrl: string; logger: Logger };

/** At most this many emails per request, so one request stays well inside the hosting time limit. */
export const RATE_BATCH = 20;
const RATE_QUESTION_COOLDOWN_DAYS = 7;
/**
 * Every rate function refuses Support in the database (0142, 0146, 0149: Admin and Super Admin only). The routes say so
 * too (catalogue.rates.*); this keeps a refusal a 403, never a 500 (Stage 4 role matrix, 26 Dec).
 */
const rateAccess = (err: unknown): never => {
  const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
  if (code === "42501") throw new AppError("FORBIDDEN", "Rate catalogue access is not allowed");
  throw err;
};
export type RateQuestionBulkInput = { creatorIds: string[]; subject: string; messageTemplate: string; includeRecentlyEmailed: boolean; includeAlreadyAsked?: boolean };
type RateQuestionPreview = { recipients: { creatorId: string; name: string; platform: string | null; handle: string | null; subject: string; message: string; lastEmailedAt: string | null; recentlyEmailed: boolean }[]; skippedRecentlyEmailed: number; skippedIneligible: number };

function personalize(template: string, creator: { name: string; platform: string | null; handle: string | null }) {
  return template.replace(/\{\{\s*(name|platform|handle)\s*\}\}/gi, (_match, key: string) =>
    key.toLowerCase() === "name" ? creator.name : key.toLowerCase() === "platform" ? creator.platform ?? "social" : (creator.handle ?? "").replace(/^@/, ""));
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char).replace(/\n/g, "<br>");
}

/**
 * Rate questions (owner, 10 Dec): MUSHIN asks every creator with a usable email, once, their price for one video.
 * Each email has its own reply address (`+r_<token>`), so replies are filed against the creator; staff then type the
 * price, which shows on the creator's profile. Unsubscribed creators and creators asked before are never emailed.
 */
export function createRateQuestions(deps: RateQuestionDeps, h: { unsubscribeUrl: (hash: string) => string; deliver: (to: string, subject: string, creator: string) => { to: string; subject: string } }) {
  return {
    /** Sends the next batch; `remaining` is how many creators are still to ask after it. */
    async sendRateQuestions(limit = RATE_BATCH): Promise<{ sent: number; failed: number; remaining: number }> {
      const { provider, mailbox } = deps;
      if (!provider || !mailbox) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      const n = Math.max(1, Math.min(RATE_BATCH, Math.floor(limit)));
      const tokens = Array.from({ length: n }, () => randomBytes(15).toString("hex"));
      const claimed = await deps.db.withSystem((tx) => tx.execute<{ creator_id: string; reply_token: string }>(sql`select * from platform.rate_inquiry_claim(${n}, array(select jsonb_array_elements_text(${JSON.stringify(tokens)}::jsonb)))`));
      let sent = 0;
      let failed = 0;
      for (const c of claimed) {
        let ok = false;
        try {
          const info = await deps.db.withSystem(async (tx) => {
            const [r] = await tx.execute<{ value_encrypted: string; value_hash: string }>(sql`select value_encrypted, value_hash from gcp.approach_recipient(${c.creator_id})`);
            const [cr] = await tx.execute<{ name: string | null; handle: string | null; platform: string | null }>(sql`
              select display_name name, primary_handle handle, primary_platform platform from gcp.creators where id = ${c.creator_id}`);
            // The address actually emailed must not be unsubscribed (security review, 10 Dec): the claim checked any email.
            const [sup] = r ? await tx.execute<{ reason: string }>(sql`select reason from platform.email_suppressions where recipient_hash = ${r.value_hash}`) : [];
            return r && cr && !sup ? { to: decryptSecret(r.value_encrypted, deps.encryptionKey), hash: r.value_hash, name: (cr.name ?? "").trim() || "there", handle: cr.handle ?? "", platform: cr.platform ?? "" } : null;
          });
          if (info) {
            const mail = creatorRateQuestionEmail.render({ name: info.name, platform: info.platform, handle: info.handle, replyMailto: `mailto:${replyAddress(mailbox, c.reply_token)}`, unsubscribeUrl: h.unsubscribeUrl(info.hash) }, deps.appUrl);
            const d = h.deliver(info.to, mail.subject, info.name);
            const result = await provider.send({ sendId: `rate-question:${c.creator_id}`, from: deps.from, replyTo: replyAddress(mailbox, c.reply_token), to: d.to, subject: d.subject, text: mail.text, html: mail.html, unsubscribeUrl: h.unsubscribeUrl(info.hash) });
            ok = result.ok;
          }
        } catch (err) {
          deps.logger.warn({ err, creatorId: c.creator_id }, "rate question could not be sent");
        }
        await deps.db.withSystem((tx) => tx.execute(sql`select platform.rate_inquiry_sent(${c.creator_id}, ${ok})`));
        if (ok) sent++;
        else failed++;
      }
      const [left] = await deps.db.withSystem((tx) => tx.execute<{ n: number }>(sql`
        select platform.rate_inquiry_remaining() n`));
      return { sent, failed, remaining: left?.n ?? 0 };
    },

    /** Failed sends are asked again on the next run. */
    async retryFailedRateQuestions(): Promise<{ reset: number }> {
      const [r] = await deps.db.withSystem((tx) => tx.execute<{ n: number }>(sql`select platform.rate_inquiry_forget_failed() n`));
      return { reset: r?.n ?? 0 };
    },

    /** Exactly the creators currently visible in customer search, with existing inquiries joined when present. */
    async rateInquiries(staffId: string): Promise<{ inquiries: RateInquiry[]; canReadReplies: boolean }> {
      const rows = await deps.db.withStaff(staffId, (tx) => tx.execute<{ inquiry_id: string; creator_id: string; name: string; handle: string | null; primary_platform: string | null; status: RateInquiry["status"]; sent_at: string; replied_at: string | null; has_reply: boolean; rate: number | null }>(sql`select * from platform.staff_rate_inquiry_metadata(${staffId})`)).catch(rateAccess);
      const [permission] = await deps.db.withStaff(staffId, (tx) => tx.execute<{ allowed: boolean }>(sql`select platform.staff_can_read_creator_conversations(${staffId}) allowed`));
      const replies = permission?.allowed ? await deps.db.withStaff(staffId, (tx) => tx.execute<{ inquiry_id: string; reply_body: string }>(sql`select * from platform.staff_rate_inquiry_replies(${staffId})`)) : [];
      const replyById = new Map(replies.map((r) => [r.inquiry_id, r.reply_body]));
      const targets = await deps.db.withSystem((tx) => tx.execute<{ creator_id: string; published_rate_count: number; draft_rate_count: number; last_rate_email_sent: string | null }>(sql`select creator_id, published_rate_count, draft_rate_count, last_rate_email_sent from platform.staff_rate_targets(${staffId})`));
      const targetById = new Map(targets.map((r) => [r.creator_id, r]));
      const eligible = await deps.db.withSystem((tx) => tx.execute<{ creator_id: string; name: string; handle: string | null; primary_platform: string | null; rate: number | null }>(sql`
        select c.id creator_id, coalesce(c.display_name, 'Creator') name, c.primary_handle handle, c.primary_platform,
          c.rate_per_video_pkr rate
        from gcp.creators c
        join gcp.creator_search_documents d on d.creator_id = c.id and d.search_eligible
        cross join lateral gcp.approach_recipient(c.id) recipient
        where c.status = 'active' and not (c.is_minor and c.minor_override_by_staff_id is null)
          and platform.creator_is_search_eligible(c.id)
          and not exists (select 1 from platform.email_suppressions s where s.recipient_hash = recipient.value_hash)
        order by c.display_name, c.id
      `));
      const byCreator = new Map(rows.map((r) => [r.creator_id, r]));
      return { inquiries: eligible.map((creator) => {
        const r = byCreator.get(creator.creator_id);
        const target = targetById.get(creator.creator_id);
        const inquirySentAt = r?.sent_at ? new Date(r.sent_at).toISOString() : null;
        const catalogueSentAt = target?.last_rate_email_sent ? new Date(target.last_rate_email_sent).toISOString() : null;
        const lastRateEmailSent = inquirySentAt && catalogueSentAt ? (inquirySentAt > catalogueSentAt ? inquirySentAt : catalogueSentAt) : inquirySentAt ?? catalogueSentAt;
        return r ? {
          inquiryId: r.inquiry_id, creatorId: r.creator_id, name: r.name, handle: r.handle, platform: r.primary_platform, status: r.status,
          sentAt: inquirySentAt, repliedAt: r.replied_at ? new Date(r.replied_at).toISOString() : null,
          hasReply: r.has_reply, reply: permission?.allowed ? replyById.get(r.inquiry_id) ?? null : null, ratePerVideoPkr: r.rate ?? creator.rate,
          publishedRateCount: Number(target?.published_rate_count ?? 0), draftRateCount: Number(target?.draft_rate_count ?? 0), lastRateEmailSent,
        } : {
          inquiryId: null, creatorId: creator.creator_id, name: creator.name, handle: creator.handle, platform: creator.primary_platform,
          status: "not_sent" as const, sentAt: null, repliedAt: null, hasReply: false, reply: null, ratePerVideoPkr: creator.rate,
          publishedRateCount: Number(target?.published_rate_count ?? 0), draftRateCount: Number(target?.draft_rate_count ?? 0), lastRateEmailSent,
        };
      }), canReadReplies: permission?.allowed === true };
    },

    async previewSelectedRateQuestions(input: RateQuestionBulkInput, staffId: string): Promise<RateQuestionPreview> {
      const { inquiries } = await this.rateInquiries(staffId);
      const byId = new Map(inquiries.map((q) => [q.creatorId, q]));
      const cutoff = Date.now() - RATE_QUESTION_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
      const recipients: RateQuestionPreview["recipients"] = [];
      let skippedRecentlyEmailed = 0;
      let skippedIneligible = 0;
      for (const creatorId of [...new Set(input.creatorIds)]) {
        const q = byId.get(creatorId);
        if (!q || (q.status !== "not_sent" && !(input.includeAlreadyAsked === true && (q.status === "sent" || q.status === "replied" || q.status === "failed")))) { skippedIneligible++; continue; }
        const last = q.lastRateEmailSent;
        const recentlyEmailed = Boolean(last && new Date(last).getTime() >= cutoff);
        if (recentlyEmailed && !input.includeRecentlyEmailed) { skippedRecentlyEmailed++; continue; }
        if (q.publishedRateCount > 0) { skippedIneligible++; continue; }
        const [recipient] = await deps.db.withSystem((tx) => tx.execute<{ value_hash: string }>(sql`select value_hash from gcp.approach_recipient(${creatorId})`));
        if (!recipient) { skippedIneligible++; continue; }
        const creator = { name: q.name || "there", platform: q.platform, handle: q.handle };
        const message = `${personalize(input.messageTemplate, creator).trim()}\n\n—\nSent by the MUSHIN team. MUSHIN Technologies · Karachi, Pakistan\nTo stop receiving emails from MUSHIN: ${h.unsubscribeUrl(recipient.value_hash)}`;
        recipients.push({ creatorId, name: creator.name, platform: q.platform, handle: q.handle,
          subject: personalize(input.subject, creator).trim(), message, lastEmailedAt: last, recentlyEmailed });
      }
      return { recipients, skippedRecentlyEmailed, skippedIneligible };
    },

    /** Sends only recipients from the explicit staff selection after its preview, in atomic batches of 20. */
    async sendSelectedRateQuestions(input: RateQuestionBulkInput, staffId: string): Promise<{ sent: number; failed: number; skippedRecentlyEmailed: number; skippedIneligible: number }> {
      const { provider, mailbox } = deps;
      if (!provider || !mailbox) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      const preview = await this.previewSelectedRateQuestions(input, staffId);
      const previewById = new Map(preview.recipients.map((recipient) => [recipient.creatorId, recipient]));
      let sent = 0; let failed = 0; let claimedCount = 0;
      for (let i = 0; i < preview.recipients.length; i += RATE_BATCH) {
        const batch = preview.recipients.slice(i, i + RATE_BATCH);
        const tokens = batch.map(() => randomBytes(15).toString("hex"));
        const creatorIdsJson = JSON.stringify(batch.map((x) => x.creatorId));
        const tokensJson = JSON.stringify(tokens);
        const claimed = await deps.db.withSystem((tx) => tx.execute<{ creator_id: string; reply_token: string; attempt: number }>(sql`select * from platform.rate_inquiry_claim_selected(
          array(select jsonb_array_elements_text(${creatorIdsJson}::jsonb)::uuid),
          array(select jsonb_array_elements_text(${tokensJson}::jsonb)), ${input.includeAlreadyAsked === true})`));
        claimedCount += claimed.length;
        for (const c of claimed) {
          let ok = false;
          try {
            const info = await deps.db.withSystem(async (tx) => {
              const [r] = await tx.execute<{ value_encrypted: string; value_hash: string }>(sql`select value_encrypted, value_hash from gcp.approach_recipient(${c.creator_id})`);
              const [cr] = await tx.execute<{ name: string | null }>(sql`select display_name name from gcp.creators where id=${c.creator_id} and status='active'`);
              const [sup] = r ? await tx.execute(sql`select 1 from platform.email_suppressions where recipient_hash=${r.value_hash}`) : [];
              return r && cr && !sup ? { to: decryptSecret(r.value_encrypted, deps.encryptionKey), hash: r.value_hash, name: (cr.name ?? "").trim() || "there" } : null;
            });
            const item = previewById.get(c.creator_id);
            if (info && item) {
              const text = item.message;
              const d = h.deliver(info.to, item.subject, info.name);
              const result = await provider.send({ sendId: `rate-question:${c.creator_id}:${c.attempt}`, from: deps.from,
                replyTo: replyAddress(mailbox, c.reply_token), to: d.to, subject: d.subject, text, html: `<div style="font-family:Arial,sans-serif;line-height:1.6">${escapeHtml(text)}</div>`,
                unsubscribeUrl: h.unsubscribeUrl(info.hash) });
              ok = result.ok;
            }
          } catch (err) { deps.logger.warn({ err, creatorId: c.creator_id }, "selected rate question could not be sent"); }
          await deps.db.withSystem((tx) => tx.execute(sql`select platform.rate_inquiry_sent(${c.creator_id}, ${ok}, ${c.attempt})`));
          if (ok) sent++; else failed++;
        }
      }
      return { sent, failed, skippedRecentlyEmailed: preview.skippedRecentlyEmailed,
        skippedIneligible: preview.skippedIneligible + Math.max(0, preview.recipients.length - claimedCount) };
    },

    /** The eligible/searchable outreach pool, status, and publication coverage. No addresses or message contents. */
    async rateTargets(staffId: string) {
      const rows = await deps.db.withSystem((tx) => tx.execute<{ creator_id: string; name: string; handle: string | null; primary_platform: string | null; rate_inquiry_status: Exclude<RateInquiry["status"], "not_sent"> | null; published_rate_count: number; draft_rate_count: number; last_catalogue_change: string | null; last_rate_email_sent: string | null; last_catalogue_email_status: "sending" | "sent" | "failed" | "unknown" | null }>(sql`select * from platform.staff_rate_targets(${staffId})`)).catch(rateAccess);
      return rows.map((r) => ({ creatorId: r.creator_id, name: r.name, handle: r.handle, platform: r.primary_platform,
        inquiryStatus: r.rate_inquiry_status, publishedRateCount: Number(r.published_rate_count), draftRateCount: Number(r.draft_rate_count),
        lastCatalogueChange: r.last_catalogue_change ? new Date(r.last_catalogue_change).toISOString() : null,
        lastRateEmailSent: r.last_rate_email_sent ? new Date(r.last_rate_email_sent).toISOString() : null,
        lastCatalogueEmailStatus: r.last_catalogue_email_status }));
    },

    /** Staff-only catalogue editor; customer profile reads are separately protected by published-only RLS. */
    async creatorRates(creatorId: string, staffId: string) {
      // The database allows Admin and CEO only (0142); Support gets a 403 like the save path, never a 500 (staff E2E, 25 Dec).
      const rows = await deps.db.withSystem((tx) => tx.execute<{ id: string; service: string; amount: string | number; amount_label: string | null; currency: string; deliverables: string; terms: string; origin: "admin" | "creator" | "legacy"; publication_status: "draft" | "published" | "archived"; inquiry_id: string | null; updated_at: string }>(sql`select * from platform.staff_creator_rates(${creatorId}, ${staffId})`))
        .catch(rateAccess);
      return rows.map((r) => ({ id: r.id, service: r.service, amount: Number(r.amount), amountLabel: r.amount_label, currency: r.currency, deliverables: r.deliverables,
        terms: r.terms, origin: r.origin, publicationStatus: r.publication_status, inquiryId: r.inquiry_id, updatedAt: new Date(r.updated_at).toISOString() }));
    },

    async saveCreatorRate(input: { id?: string | null; creatorId: string; origin: "admin" | "creator"; service: string; amount: number; amountLabel?: string | null; currency: string;
      deliverables: string; terms: string; internalNotes: string | null; publicationStatus: "draft" | "published" | "archived"; inquiryId: string | null }, staffId: string) {
      await deps.db.withStaff(staffId, async (tx) => {
        const [saved] = await tx.execute<{ id: string }>(sql`select platform.staff_creator_rate_save(
          ${input.id ?? null}, ${input.creatorId}, ${input.origin}, ${input.service}, ${input.amount}, ${input.currency},
          ${input.deliverables}, ${input.terms}, ${input.internalNotes}, ${input.publicationStatus}, ${input.inquiryId}, ${staffId}) id`);
        if (saved?.id) await tx.execute(sql`select platform.staff_creator_rate_label(${saved.id}, ${input.amountLabel ?? null}, ${staffId})`);
      }).catch((err: unknown) => {
        const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
        if (code === "P0002") throw new AppError("NOT_FOUND", "Creator or rate not found");
        if (code === "22023") throw new AppError("VALIDATION_FAILED", "Check the rate details and publication status");
        if (code === "42501") throw new AppError("FORBIDDEN", "Rate catalogue access is not allowed");
        throw err;
      });
    },

    async creatorRateHistory(creatorId: string, staffId: string) {
      const rows = await deps.db.withSystem((tx) => tx.execute<{ rate_id: string; action: "insert" | "update" | "delete"; snapshot: Record<string, unknown>; actor_staff_id: string | null; recorded_at: string }>(sql`select * from platform.staff_creator_rate_history(${creatorId}, ${staffId})`)).catch(rateAccess);
      return rows.map((r) => ({ rateId: r.rate_id, action: r.action, snapshot: r.snapshot, actorStaffId: r.actor_staff_id, recordedAt: new Date(r.recorded_at).toISOString() }));
    },

    async previewRateCatalogue(creatorIds: string[], staffId: string) {
      const selected = new Set(creatorIds);
      const eligible = new Map((await deps.db.withSystem((tx) => tx.execute<{ creator_id: string; name: string; handle: string | null; primary_platform: string | null; rate_inquiry_status: RateInquiry["status"] | null; published_rate_count: number; draft_rate_count: number; last_catalogue_change: string | null; last_rate_email_sent: string | null; last_catalogue_email_status: "sending" | "sent" | "failed" | "unknown" | null }>(sql`select * from platform.staff_rate_targets(${staffId})`)).catch(rateAccess))
        .filter((x) => selected.has(x.creator_id)).map((x) => [x.creator_id, {
          creatorId: x.creator_id, name: x.name, handle: x.handle, platform: x.primary_platform, inquiryStatus: x.rate_inquiry_status,
          publishedRateCount: Number(x.published_rate_count), draftRateCount: Number(x.draft_rate_count), lastCatalogueChange: x.last_catalogue_change,
          lastRateEmailSent: x.last_rate_email_sent,
        }]));
      const previews = [];
      for (const creatorId of selected) {
        const target = eligible.get(creatorId);
        if (!target || target.publishedRateCount === 0) continue;
        const [to] = await deps.db.withSystem((tx) => tx.execute<{ value_encrypted: string; value_hash: string }>(sql`select value_encrypted, value_hash from gcp.approach_recipient(${creatorId})`));
        if (!to) continue;
        const [suppressed] = await deps.db.withSystem((tx) => tx.execute(sql`select 1 from platform.email_suppressions where recipient_hash = ${to.value_hash}`));
        if (suppressed) continue;
        const rateRows = await deps.db.withSystem((tx) => tx.execute<{ id: string; service: string; amount: string | number; amount_label: string | null; currency: string; deliverables: string; terms: string; origin: "admin" | "creator" | "legacy"; publication_status: "draft" | "published" | "archived"; inquiry_id: string | null; updated_at: string }>(sql`select * from platform.staff_creator_rates(${creatorId}, ${staffId})`));
        const rates = rateRows.map((r) => ({ id: r.id, service: r.service, amount: Number(r.amount), amountLabel: r.amount_label, currency: r.currency, deliverables: r.deliverables,
          terms: r.terms, origin: r.origin, publicationStatus: r.publication_status, inquiryId: r.inquiry_id, updatedAt: new Date(r.updated_at).toISOString() }));
        const published = rates.filter((r) => r.publicationStatus === "published");
        if (!published.length) continue;
        const message = [
          `Hello ${target.name},`, "", "Here are the current published rates in your MUSHIN creator catalogue:", "",
          ...published.map((r) => [`${r.service}: ${r.currency} ${r.amountLabel ?? r.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}`,
            ...(r.deliverables ? [`Deliverables: ${r.deliverables}`] : []), ...(r.terms ? [`Terms: ${r.terms}`] : [])].join("\n")),
          "", "Please reply if any of these details need an update.",
        ].join("\n\n");
        const d = h.deliver("preview@mushin.invalid", `Your MUSHIN creator rate catalogue`, target.name);
        const mail = creatorTeamMessageEmail.render({ subject: d.subject, message, unsubscribeUrl: h.unsubscribeUrl(to.value_hash) }, deps.appUrl);
        const snapshot = { creatorId, name: target.name, subject: mail.subject, body: mail.text, rates: published };
        const snapshotHash = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
        previews.push({ creatorId, name: target.name, subject: mail.subject, body: mail.text, rates: published, snapshotHash });
      }
      return previews;
    },

    /** Explicitly selected and preview-hash-bound sends only; rate changes never trigger this method automatically. */
    async sendRateCatalogue(selections: { creatorId: string; snapshotHash: string }[], staffId: string) {
      if (!deps.provider || !deps.mailbox) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      const fresh = await this.previewRateCatalogue(selections.map((x) => x.creatorId), staffId);
      const byCreator = new Map(fresh.map((x) => [x.creatorId, x]));
      const stale: string[] = [];
      let sent = 0;
      let failed = 0;
      for (const selection of selections) {
        const preview = byCreator.get(selection.creatorId);
        if (!preview || preview.snapshotHash !== selection.snapshotHash) { stale.push(selection.creatorId); continue; }
        const [recipient] = await deps.db.withSystem((tx) => tx.execute<{ value_encrypted: string; value_hash: string }>(sql`select value_encrypted, value_hash from gcp.approach_recipient(${selection.creatorId})`));
        if (!recipient) { stale.push(selection.creatorId); continue; }
        const [suppressed] = await deps.db.withSystem((tx) => tx.execute<{ reason: string }>(sql`select reason from platform.email_suppressions where recipient_hash = ${recipient.value_hash}`));
        if (suppressed) { stale.push(selection.creatorId); continue; }
        const token = randomBytes(15).toString("hex");
        const sendKey = `rate-catalogue:${selection.creatorId}:${token}`;
        const [record] = await deps.db.withSystem((tx) => tx.execute<{ id: string }>(sql`select platform.staff_rate_send_record(
          ${selection.creatorId}, ${recipient.value_hash}, ${preview.subject}, ${preview.body}, ${JSON.stringify(preview.rates)}::jsonb,
          ${token}, 'sending', null, null, ${staffId}) id`));
        if (!record) { failed++; continue; }
        let status: "sent" | "failed" | "unknown" = "unknown";
        let providerId: string | null = null;
        let errorCode: string | null = null;
        try {
          const d = h.deliver(decryptSecret(recipient.value_encrypted, deps.encryptionKey), preview.subject, preview.name);
          const result = await deps.provider.send({ sendId: sendKey, from: deps.from, replyTo: replyAddress(deps.mailbox, token),
            to: d.to, subject: d.subject, text: preview.body,
            unsubscribeUrl: h.unsubscribeUrl(recipient.value_hash), template: "creator_rate_catalogue_update" });
          if (result.ok) { status = "sent"; providerId = result.messageId; sent++; }
          else { status = "failed"; errorCode = result.reason.slice(0, 80); failed++; }
        } catch (err) {
          status = "unknown";
          errorCode = err instanceof Error ? err.name.slice(0, 80) : "send_unknown";
          failed++;
          deps.logger.warn({ creatorId: selection.creatorId }, "catalogue rate email outcome is unknown");
        }
        await deps.db.withSystem((tx) => tx.execute(sql`select platform.staff_rate_send_finish(${record.id}, ${status}, ${providerId}, ${errorCode}, ${staffId})`));
      }
      return { sent, failed, stale };
    },

    async rateCatalogueSends(creatorId: string, staffId: string) {
      try {
        const rows = await deps.db.withStaff(staffId, (tx) => tx.execute<{ id: string; subject: string; body: string; rates_snapshot: Array<{ id: string; service: string; amount: number; amountLabel?: string | null; currency: string; deliverables: string; terms: string; origin: "admin" | "creator" | "legacy"; publicationStatus: "draft" | "published" | "archived"; inquiryId: string | null; updatedAt: string }>; status: "sending" | "sent" | "failed" | "unknown"; provider_message_id: string | null; error_code: string | null; created_at: string; sent_at: string | null }>(sql`select * from platform.staff_rate_sends(${creatorId}, ${staffId})`));
        return rows.map((r) => ({ id: r.id, subject: r.subject, body: r.body, ratesSnapshot: r.rates_snapshot.map((rate) => ({ ...rate, amountLabel: rate.amountLabel ?? null })), status: r.status,
          providerMessageId: r.provider_message_id, errorCode: r.error_code, createdAt: new Date(r.created_at).toISOString(),
          sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : null }));
      } catch (err) {
        const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
        if (code === "42501") throw new AppError("FORBIDDEN", "Only the designated CEO account can read creator conversations.");
        throw err;
      }
    },

    /** Puts (or clears, with null) the creator's price for one video, in PKR. */
    async setCreatorRate(creatorId: string, pkr: number | null, staffId: string): Promise<void> {
      await deps.db.withSystem((tx) => tx.execute(sql`select platform.set_creator_rate(${creatorId}, ${pkr}, ${staffId})`)).catch((err: unknown) => {
        const code = (err as { code?: string; cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
        if (code === "P0002") throw new AppError("NOT_FOUND", "Creator not found");
        if (code === "22023") throw new AppError("VALIDATION_FAILED", "The price must be between 0 and 100,000,000.");
        throw err;
      });
    },
  };
}
