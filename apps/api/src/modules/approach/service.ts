import { randomBytes, createHmac } from "node:crypto";
import { sql } from "drizzle-orm";
import { approachAction, fillTemplate, type ApproachSummary, type ApproachThread, type MessageTemplate } from "@mushin/contracts";
import { AppError, decryptSecret, encryptSecret, sha256Hex, type Logger, type NotifyEmailConfig, type TenantContext } from "@mushin/core";
import type { Db, TenantTx } from "@mushin/db";
import { ImapReplyInbox, replyAddress, type EmailAttachment, type EmailProvider, type ReplyInbox } from "@mushin/integrations";
import type { BillingService } from "../billing/index";
import { giveBackAllowance, takeAllowance } from "../billing/index";
import { MAX_CAMPAIGN_CREATORS } from "../campaigns/index";
import { ineligibleCreatorIds, ineligibleError, isVisibleCreator, lockedForWorkspace } from "../creators/index";
import { creatorApproachEmail } from "../../email/templates/creator-approach";
import type { ApproachFiles } from "./files";
import { createRateQuestions } from "./rates";
import { createStaffInbox } from "./staff-inbox";
import { creatorTeamMessageEmail } from "../../email/templates/creator-team-message";

/**
 * Approach (owner, 6 Dec). A customer writes to a creator through MUSHIN; MUSHIN sends it from its own mailbox with a
 * per-conversation reply address, and the creator's replies come back into the conversation. Neither side ever sees the
 * other's email address (owner: "make sure creator and platform user don't see each other's emails"): the customer's
 * address is never in the email, the creator's address never leaves the server, and any email address or phone number
 * typed into a message, in either direction, is replaced before it is passed on.
 */
export type ApproachDeps = {
  db: Db;
  billing: Pick<BillingService, "engine">;
  /** Null when email sending is off on this server. */
  provider: EmailProvider | null;
  /** The mailbox that sends and receives (SMTP user, e.g. mushin.app@gmail.com) and the display sender. */
  mailbox: string | null;
  from: string;
  inbox: ReplyInbox | null;
  encryptionKey: Buffer;
  unsubscribeKey: Buffer;
  appUrl: string;
  logger: Logger;
  now?: () => Date;
  /**
   * Testing (owner, 9 Dec: "do not email them, just email me"): when set, every email meant for a creator (Approach,
   * replies, staff messages) goes to this address instead, with the creator's name in the subject. Unset = creators.
   */
  testRecipient?: string | null;
  /** How often the inbox may be read (default once a minute); tests read it every time. */
  inboxEveryMs?: number;
  /** Attachments (owner, 9 Dec); null or unset = emails without files only. */
  files?: ApproachFiles | null;
  /** Creator portal (Stage 2): a claim link for the first email (CREATOR_CLAIM_LINKS on); null = none. */
  claimLink?: ((creatorId: string, recipientHash: string) => Promise<string | null>) | null;
  /** Creator portal (Stage 2): contact details in a brand's message are logged for staff (log only). */
  onBrandMessage?: ((o: { userId: string; workspaceId: string; approachId: string; text: string }) => Promise<void>) | null;
};

/** Abuse limit: one person sends at most this many Approach emails an hour. */
export const APPROACH_SENDS_PER_HOUR = 30;
const INBOX_EVERY_MS = 60_000;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// A phone-like run: 10+ digits (a Pakistani landline with its area code, or a mobile), allowing spaces, dashes, dots and
// brackets, optionally after "+". Dates and times have fewer digits and stay (audit 7 Dec).
const PHONE = /(?:\+?\d[\d\s().-]{8,}\d)/g;
// Links: a scheme, "www.", or a domain followed by a path (audit 7 Dec: no links through MUSHIN's address, against phishing).
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/\S*/gi;
/** Removes email addresses, links and phone numbers from a message (both directions). */
/**
 * The mailbox creators reply to: with Gmail sending (SMTP) the sending mailbox, with Resend (owner, 9 Dec) the separate
 * reply inbox. Used by the API and by the worker, which reads it every minute (owner, 10 Dec).
 */
export function approachReplyInbox(c: { notifyEmail: NotifyEmailConfig; approachMailbox: { user: string; pass: string; imapHost: string } | null }): ReplyInbox | null {
  if (c.notifyEmail.mode === "smtp") return new ImapReplyInbox({ host: c.notifyEmail.host.replace(/^smtp\./, "imap."), port: 993, user: c.notifyEmail.user, pass: c.notifyEmail.pass });
  return c.approachMailbox ? new ImapReplyInbox({ host: c.approachMailbox.imapHost, port: 993, user: c.approachMailbox.user, pass: c.approachMailbox.pass }) : null;
}

/** Files every new reply in its conversation (contact details hidden); a known message id is skipped. Returns how many. */
export async function fileReplies(db: Db, inbox: ReplyInbox, encryptionKey?: Buffer): Promise<number> {
  return inbox.fetchReplies(async (r) => {
    // The token is either a conversation's or a rate question's (owner, 10 Dec); each function ignores tokens not its own.
    await db.withSystem(async (tx) => {
      if (r.token) {
        await tx.execute(sql`select platform.approach_receive(${r.token}, ${r.messageId}, ${hideContacts(r.body)})`);
        await tx.execute(sql`select platform.rate_inquiry_receive(${r.token}, ${r.messageId}, ${r.body})`);
      }
      // Staff inbox (owner, 10 Dec): everything but a brand's own conversation, the sender's address sealed like a contact.
      const from = (r.from ?? "").trim().toLowerCase();
      if (encryptionKey && from.includes("@")) {
        await tx.execute(sql`select platform.inbox_receive(${r.token}, ${r.messageId}, ${encryptSecret(from, encryptionKey)}, ${sha256Hex(from)}, ${r.fromName ?? null}, ${r.subject ?? ""}, ${r.body})`);
        await tx.execute(sql`select platform.staff_notify_creator_reply(${r.messageId})`);
      }
    });
  });
}

export function hideContacts(text: string): string {
  return text.replace(EMAIL, "[email hidden]").replace(LINK, "[link hidden]").replace(PHONE, (m) => (m.replace(/\D/g, "").length >= 10 ? "[phone hidden]" : m));
}

export const approachSubject = (brand: string) => `${brand.trim() || "A brand"} wants to work with you`.slice(0, 200);
export { APPROACH_INTRO } from "../../email/templates/creator-approach";

/** Why the mailbox could not be read, in words staff can act on; never the server's raw text (it can carry an address). */
export function mailboxProblem(err: unknown): string {
  const e = (err ?? {}) as { authenticationFailed?: boolean; code?: unknown };
  if (e.authenticationFailed) return "MUSHIN could not sign in to the mailbox. The Gmail app password may have been revoked or changed, or IMAP may be turned off in Gmail's settings.";
  const code = typeof e.code === "string" && /^[A-Z_]{2,40}$/.test(e.code) ? e.code : null;
  if (code && ["ETIMEDOUT", "ECONNRESET", "ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN", "NoConnection"].includes(code)) return `The mailbox did not answer (${code}). It is tried again when this page next opens.`;
  return `The mailbox could not be read${code ? ` (${code})` : ""}. It is tried again when this page next opens.`;
}

export type MailboxStatus = { setUp: boolean; readAt: string | null; ok: boolean; filed: number; problem: string | null };

export function createApproachService(deps: ApproachDeps) {
  const now = deps.now ?? (() => new Date());
  const tenant = (ctx: TenantContext) => ({ userId: ctx.userId, workspaceId: ctx.workspaceId });
  const actor = (ctx: TenantContext) => ({ userId: ctx.userId, requestId: ctx.requestId });
  const sign = (hash: string) => createHmac("sha256", deps.unsubscribeKey).update(`unsubscribe:${hash}`).digest("hex").slice(0, 32);
  const unsubscribeUrl = (hash: string) => `${deps.appUrl}/unsubscribe?t=${hash}.${sign(hash)}`;
  let inboxAt = 0;
  let inboxRun: Promise<void> | null = null;
  // The last mailbox read by this process (owner, 31 Dec: mail was missing from the staff inbox and the read error was only
  // logged, which Vercel keeps for 30 minutes). The staff inbox shows it.
  let lastRead: MailboxStatus | null = null;

  /**
   * Reads new creator replies, at most once a minute per process, and files each in its conversation. A Gmail push
   * (owner, 8 Dec) asks with a shorter gap, so a reply shows within seconds without reading the mailbox on every push.
   */
  async function syncInbox(o?: { minGapMs?: number }): Promise<void> {
    const inbox = deps.inbox;
    if (!inbox || Date.now() - inboxAt < (o?.minGapMs ?? deps.inboxEveryMs ?? INBOX_EVERY_MS)) return;
    inboxAt = Date.now();
    inboxRun ??= (async () => {
      try {
        // Each reply is saved before it is marked read; saving twice is harmless (approach_receive skips a known message id).
        const filed = await fileReplies(deps.db, inbox, deps.encryptionKey);
        if (filed) deps.logger.info({ replies: filed }, "approach replies filed");
        lastRead = { setUp: true, readAt: new Date().toISOString(), ok: true, filed, problem: null };
      } catch (err) {
        deps.logger.warn({ err }, "approach inbox could not be read");
        lastRead = { setUp: true, readAt: new Date().toISOString(), ok: false, filed: 0, problem: mailboxProblem(err) };
      }
    })().finally(() => {
      inboxRun = null;
    });
    await inboxRun;
  }

  async function recipient(tx: TenantTx, creatorId: string): Promise<{ value: string; hash: string } | null> {
    const [r] = await tx.execute<{ value_encrypted: string; value_hash: string }>(sql`select value_encrypted, value_hash from gcp.approach_recipient(${creatorId})`);
    return r ? { value: decryptSecret(r.value_encrypted, deps.encryptionKey), hash: r.value_hash } : null;
  }

  async function creatorName(tx: TenantTx, creatorId: string): Promise<string> {
    const [c] = await tx.execute<{ name: string | null }>(sql`select display_name name from gcp.creators where id = ${creatorId}`);
    return (c?.name ?? "").trim() || "there";
  }

  const toTemplate = (r: { id: string; name: string; body: string; updated_at: string }): MessageTemplate => ({ id: r.id, name: r.name, body: r.body, updatedAt: new Date(r.updated_at).toISOString() });
  /** A workspace has at most this many templates. */
  const MAX_TEMPLATES = 50;
  const duplicateName = (err: unknown) => {
    const code = (err as { code?: string; cause?: { code?: string } })?.cause?.code ?? (err as { code?: string })?.code;
    return code === "23505" ? new AppError("CONFLICT", "You already have a template with this name.", { reason: "template_name_taken" }) : err;
  };

  async function guardSend(tx: TenantTx, ctx: TenantContext, hash: string) {
    const [sup] = await tx.execute<{ reason: string }>(sql`select reason from platform.email_suppressions where recipient_hash = ${hash}`);
    if (sup) throw new AppError("CONFLICT", "This creator asked not to receive emails through MUSHIN.", { reason: "recipient_suppressed" });
    // Simultaneous sends by one person wait here, so the hourly count cannot be passed by racing (security review).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`approach-send:${ctx.userId}`}, 0))`);
    const [n] = await tx.execute<{ n: number }>(sql`select count(*)::int n from wp.approach_messages where sent_by = ${ctx.userId} and direction = 'out' and created_at > now() - interval '1 hour'`);
    if ((n?.n ?? 0) >= APPROACH_SENDS_PER_HOUR) throw new AppError("RATE_LIMITED", `You can send up to ${APPROACH_SENDS_PER_HOUR} messages an hour. Try again later.`);
    // Every email the brand sends counts towards the plan's Approach emails (owner's plan table, 7 Dec).
    await takeAllowance(tx, ctx.workspaceId, "outreachEmailsPerMonth", now());
  }

  /** The checked files an email names (owner, 9 Dec); none when it names none. */
  const attached = async (tx: TenantTx, ctx: TenantContext, ids: readonly string[] | undefined) => {
    if (!ids?.length) return [];
    if (!deps.files) throw new AppError("PROVIDER_UNAVAILABLE", "Attachments are unavailable right now.");
    return deps.files.forEmail(tx, ctx, ids);
  };

  /** An email that could not be sent does not count (audit 7 Dec). The API role may only raise usage, so the worker role lowers it. */
  const giveBack = (ctx: TenantContext) => deps.db.withWorkspace(ctx.workspaceId, (tx) => giveBackAllowance(tx, ctx.workspaceId, "outreachEmailsPerMonth", now()));

  /** The address an email for a creator really goes to, and its subject (test mode sends it to the owner instead). */
  const deliver = (to: string, subject: string, creator: string) =>
    deps.testRecipient ? { to: deps.testRecipient, subject: `[TEST, for ${creator}] ${subject}`.slice(0, 250) } : { to, subject };

  async function send(o: { workspaceId: string; files?: Parameters<ApproachFiles["contents"]>[0]; messageId: string; to: string; hash: string; token: string; subject: string; text: string; html?: string; creator: string }) {
    const { provider, mailbox } = deps;
    if (!provider || !mailbox) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
    const d = deliver(o.to, o.subject, o.creator);
    // The files are read here, so a file that cannot be read marks the message failed like any refused send.
    const result = await (o.files?.length && deps.files ? deps.files.contents(o.files) : Promise.resolve([] as EmailAttachment[]))
      .then((attachments) => provider.send({ sendId: `approach:${o.messageId}`, from: deps.from, replyTo: replyAddress(mailbox, o.token), to: d.to, subject: d.subject, text: o.text, ...(o.html ? { html: o.html } : {}), ...(attachments.length ? { attachments } : {}), unsubscribeUrl: unsubscribeUrl(o.hash) }))
      .catch((err: unknown) => ({ ok: false as const, reason: err instanceof Error ? err.message : "send failed", retryable: true }));
    // As the workspace (audit 9 Dec): its rows are only visible inside it, so a system update matched nothing and the
    // message stayed "requested" even though it was sent.
    await deps.db.withWorkspace(o.workspaceId, (tx) =>
      tx.execute(result.ok
        ? sql`update wp.approach_messages set status = 'sent', provider_message_id = ${result.messageId} where id = ${o.messageId}`
        : sql`update wp.approach_messages set status = 'failed', failure_reason = ${result.reason.slice(0, 300)} where id = ${o.messageId}`),
    );
    if (!result.ok) throw new AppError("PROVIDER_UNAVAILABLE", "The email could not be sent. Nothing was charged; try again.");
  }

  /** A brand's message in the creator email design (apps/api/src/email/templates/creator-approach.ts). No contact details either way. */
  const brandEmail = (o: { brand: string; subject: string; body: string; hash: string; token: string; first: boolean; files?: readonly { file_name: string; content_type: string; size_bytes: number | null }[]; claimUrl?: string | null }) =>
    creatorApproachEmail.render(
      {
        brand: o.brand, subject: o.subject, body: o.body, first: o.first, unsubscribeUrl: unsubscribeUrl(o.hash), replyMailto: deps.mailbox ? `mailto:${replyAddress(deps.mailbox, o.token)}` : null, claimUrl: o.claimUrl ?? null,
        files: (o.files ?? []).map((f) => ({ fileName: f.file_name, contentType: f.content_type, sizeBytes: f.size_bytes })),
      },
      deps.appUrl,
    );

  async function summaries(tx: TenantTx, where: ReturnType<typeof sql>): Promise<ApproachSummary[]> {
    const rows = await tx.execute<{ campaign_id: string | null; campaign_name: string | null; id: string; creator_id: string; name: string | null; handle: string | null; platform: string | null; avatar_url: string | null; subject: string; status: "open" | "closed"; unread_replies: number; last_message_at: string; created_at: string; preview: string | null }>(sql`
      select a.campaign_id, k.name campaign_name, a.id, a.creator_id, c.display_name name, c.primary_handle handle, c.primary_platform platform, c.avatar_url, a.subject, a.status, a.unread_replies,
        a.last_message_at, a.created_at,
        (select left(m.body, 160) from wp.approach_messages m where m.approach_id = a.id order by m.created_at desc limit 1) preview
      from wp.approaches a left join gcp.creators c on c.id = a.creator_id left join wp.campaigns k on k.id = a.campaign_id
      where ${where} order by a.last_message_at desc limit 200`);
    return rows.map((r) => ({
      id: r.id,
      creator: { id: r.creator_id, name: r.name ?? "Creator", handle: r.handle, platform: r.platform, avatarUrl: r.avatar_url },
      subject: r.subject,
      campaign: r.campaign_id ? { id: r.campaign_id, name: r.campaign_name ?? "Campaign" } : null,
      status: r.status,
      unreadReplies: Number(r.unread_replies),
      lastMessageAt: new Date(r.last_message_at).toISOString(),
      lastPreview: r.preview ?? "",
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  return {
    ...createRateQuestions(deps, { unsubscribeUrl, deliver }),
    ...createStaffInbox(deps, { unsubscribeUrl, deliver }),
    syncInbox,

    /** Outreach templates (owner, 7 Dec): the workspace's reusable messages, newest first. */
    async templates(ctx: TenantContext): Promise<MessageTemplate[]> {
      const rows = await deps.db.withTenant(tenant(ctx), (tx) =>
        tx.execute<{ id: string; name: string; body: string; updated_at: string }>(sql`select id, name, body, updated_at from wp.message_templates where workspace_id = ${ctx.workspaceId} order by updated_at desc`),
      );
      return rows.map(toTemplate);
    },

    async saveTemplate(ctx: TenantContext, input: { name: string; body: string }, id?: string): Promise<MessageTemplate> {
      return deps.db.withTenant(tenant(ctx), async (tx) => {
        try {
          if (id) {
            const [r] = await tx.execute<{ id: string; name: string; body: string; updated_at: string }>(sql`
              update wp.message_templates set name = ${input.name}, body = ${input.body}, updated_at = now() where id = ${id} and workspace_id = ${ctx.workspaceId} returning id, name, body, updated_at`);
            if (!r) throw new AppError("NOT_FOUND", "Template not found");
            return toTemplate(r);
          }
          await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`message-templates:${ctx.workspaceId}`}, 0))`);
          const [n] = await tx.execute<{ n: number }>(sql`select count(*)::int n from wp.message_templates where workspace_id = ${ctx.workspaceId}`);
          if ((n?.n ?? 0) >= MAX_TEMPLATES) throw new AppError("CONFLICT", `You can keep up to ${MAX_TEMPLATES} templates. Delete one first.`);
          const [r] = await tx.execute<{ id: string; name: string; body: string; updated_at: string }>(sql`
            insert into wp.message_templates (workspace_id, name, body, created_by) values (${ctx.workspaceId}, ${input.name}, ${input.body}, ${ctx.userId}) returning id, name, body, updated_at`);
          if (!r) throw new Error("template insert returned no row");
          return toTemplate(r);
        } catch (err) {
          throw duplicateName(err);
        }
      });
    },

    async deleteTemplate(ctx: TenantContext, id: string): Promise<void> {
      const rows = await deps.db.withTenant(tenant(ctx), (tx) => tx.execute<{ id: string }>(sql`delete from wp.message_templates where id = ${id} and workspace_id = ${ctx.workspaceId} returning id`));
      if (rows.length === 0) throw new AppError("NOT_FOUND", "Template not found");
    },

    sending: (): "on" | "off" => (deps.provider && deps.mailbox ? "on" : "off"),

    /**
     * Reads the mailbox for new replies and answers only when done (live, 9 Dec): on Vercel a function is frozen once it
     * has answered, so a read left running after a page loaded was cut off mid-way. The Messages page asks for this,
     * then reloads its conversations. At most every 10 seconds per process.
     */
    /** The last mailbox read by this process, or that no mailbox is set up. */
    mailboxStatus(): MailboxStatus | null {
      if (!deps.inbox) return { setUp: false, readAt: null, ok: false, filed: 0, problem: "No mailbox is set up for replies, so incoming email is not read." };
      return lastRead;
    },

    async checkReplies(): Promise<{ checked: boolean }> {
      if (!deps.inbox) return { checked: false };
      await syncInbox({ minGapMs: deps.inboxEveryMs ?? 10_000 });
      return { checked: true };
    },

    async list(ctx: TenantContext, campaignId?: string): Promise<ApproachSummary[]> {
      const inCampaign = campaignId === undefined ? sql`true` : campaignId === "none" ? sql`a.campaign_id is null` : sql`a.campaign_id = ${campaignId}`;
      return deps.db.withTenant(tenant(ctx), (tx) => summaries(tx, sql`a.workspace_id = ${ctx.workspaceId} and ${inCampaign}`));
    },

    async thread(ctx: TenantContext, id: string): Promise<ApproachThread> {
      return deps.db.withTenant(tenant(ctx), async (tx) => {
        const [s] = await summaries(tx, sql`a.id = ${id} and a.workspace_id = ${ctx.workspaceId}`);
        if (!s) throw new AppError("NOT_FOUND", "Conversation not found");
        const msgs = await tx.execute<{ id: string; direction: "out" | "in"; body: string; status: "requested" | "sent" | "failed" | "received"; failure_reason: string | null; sent_by_name: string | null; created_at: string }>(sql`
          select m.id, m.direction, m.body, m.status, m.failure_reason, u.display_name sent_by_name, m.created_at
          from wp.approach_messages m left join wp.users u on u.id = m.sent_by where m.approach_id = ${id} order by m.created_at`);
        if (s.unreadReplies > 0) await tx.execute(sql`update wp.approaches set unread_replies = 0 where id = ${id}`);
        const files = deps.files ? await deps.files.ofMessages(tx, msgs.map((m) => m.id)) : new Map();
        return {
          ...s,
          unreadReplies: 0,
          messages: msgs.map((m) => ({ id: m.id, direction: m.direction, body: m.body, status: m.status, failureReason: m.status === "failed" ? "Not sent" : null, sentBy: m.direction === "out" ? (m.sent_by_name ?? "Your team") : null, attachments: files.get(m.id) ?? [], createdAt: new Date(m.created_at).toISOString() })),
        };
      });
    },

    /** Starts a conversation: one charge (the contact price), one email. An open conversation with this creator is reused. */
    async start(ctx: TenantContext, input: { creatorId: string; campaignId: string; message: string; confirmedCost: number; attachmentIds?: string[] }): Promise<ApproachThread> {
      if (!deps.provider || !deps.mailbox) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      let body = "";
      const prepared = await deps.db.withTenant(tenant(ctx), async (tx) => {
        const [open] = await tx.execute<{ id: string }>(sql`select id from wp.approaches where workspace_id = ${ctx.workspaceId} and creator_id = ${input.creatorId} and status = 'open'`);
        if (open) throw new AppError("CONFLICT", "You already have a conversation with this creator. Continue it in its campaign.", { reason: "approach_exists", approachId: open.id });
        const [campaign] = await tx.execute<{ id: string; name: string }>(sql`select id, name from wp.campaigns where id = ${input.campaignId} and workspace_id = ${ctx.workspaceId}`);
        if (!campaign) throw new AppError("NOT_FOUND", "Campaign not found");
        const files = await attached(tx, ctx, input.attachmentIds);
        // The same rules as the profile page (security review): visible to this account (status, minor flag, another
        // account's 90-day upload) and not locked by the Pakistan-only rule.
        if (!(await isVisibleCreator(tx, input.creatorId)) || (await lockedForWorkspace(tx, input.creatorId, now()))) throw new AppError("NOT_FOUND", "Creator not found");
        const to = await recipient(tx, input.creatorId);
        if (!to) throw new AppError("CONFLICT", "MUSHIN has no working email for this creator yet.", { reason: "no_email" });
        // Priced by the creator's size (owner, 9 Dec: 100 to 750 credits); the page must show the current price.
        const [size] = await tx.execute<{ followers: number | null }>(sql`select max(followers)::bigint followers from gcp.creator_profiles where creator_id = ${input.creatorId}`);
        const action = approachAction(Number(size?.followers ?? 0));
        const price = (await deps.billing.engine.costs(tx, [action]))[action] ?? 0;
        if (input.confirmedCost !== price) throw new AppError("CONFLICT", `Approaching this creator costs ${price} credits. Check the price and try again.`, { reason: "price_changed", cost: price });
        await guardSend(tx, ctx, to.hash);
        const [ws] = await tx.execute<{ name: string }>(sql`select name from wp.workspaces where id = ${ctx.workspaceId}`);
        const brand = (ws?.name ?? "").trim() || "A brand";
        const name = await creatorName(tx, input.creatorId);
        // Template fields (owner, 7 Dec), filled before contact details are hidden.
        body = hideContacts(fillTemplate(input.message, { creator_name: name, brand, campaign: campaign.name }));
        const token = randomBytes(15).toString("hex");
        const subject = approachSubject(brand);
        const [a] = await tx.execute<{ id: string }>(sql`
          insert into wp.approaches (workspace_id, campaign_id, creator_id, requested_by, reply_token, subject) values (${ctx.workspaceId}, ${input.campaignId}, ${input.creatorId}, ${ctx.userId}, ${token}, ${subject}) returning id`).catch((err: unknown) => {
          // Two clicks at once (load test, 10 Dec): the second meets the one-open-conversation rule; answer as above, not 500.
          const e = err as { code?: string; cause?: { code?: string; constraint_name?: string } };
          if ((e.cause?.code ?? e.code) === "23505" && e.cause?.constraint_name === "approaches_one_per_creator") {
            throw new AppError("CONFLICT", "You already have a conversation with this creator. Continue it in its campaign.", { reason: "approach_exists" });
          }
          throw err;
        });
        // The creator joins the campaign's roster as contacted (or moves from identified to contacted), under the same
        // rules as adding them from Search (security review 7 Dec): eligible, and the roster not full.
        const [member] = await tx.execute<{ n: number }>(sql`select count(*)::int n from wp.campaign_creators where campaign_id = ${input.campaignId} and creator_id = ${input.creatorId}`);
        const joined = !member?.n;
        if (joined) {
          const ineligible = await ineligibleCreatorIds(tx, [input.creatorId], now());
          if (ineligible.length > 0) throw ineligibleError(ineligible);
          const [size] = await tx.execute<{ n: number }>(sql`select count(*)::int n from wp.campaign_creators where campaign_id = ${input.campaignId}`);
          if ((size?.n ?? 0) >= MAX_CAMPAIGN_CREATORS) throw new AppError("CONFLICT", `A campaign can hold up to ${MAX_CAMPAIGN_CREATORS} creators.`);
        }
        await tx.execute(sql`
          insert into wp.campaign_creators (campaign_id, workspace_id, creator_id, stage, added_by) values (${input.campaignId}, ${ctx.workspaceId}, ${input.creatorId}, 'contacted', ${ctx.userId})
          on conflict (campaign_id, creator_id) do update set stage = 'contacted', version = wp.campaign_creators.version + 1 where wp.campaign_creators.stage = 'identified'`);
        if (!a) throw new Error("approach insert returned no row");
        const [m] = await tx.execute<{ id: string }>(sql`
          insert into wp.approach_messages (approach_id, workspace_id, direction, sent_by, body, status) values (${a.id}, ${ctx.workspaceId}, 'out', ${ctx.userId}, ${body}, 'requested') returning id`);
        if (m && files.length > 0) await deps.files?.link(tx, ctx, m.id, files);
        // Held now, taken only once the email is accepted; released (and the conversation closed) if it cannot be sent.
        const held = await deps.billing.engine.reserve(tx, ctx.workspaceId, { action, confirmedCost: price, refType: "approach", refId: a.id }, actor(ctx));
        return { approachId: a.id, messageId: m?.id ?? "", to, token, subject, brand, reservationId: held.reservationId, joined, name, files };
      });
      // Best effort: a claim link or the leakage log never stops the email.
      const claimUrl = deps.claimLink ? await deps.claimLink(input.creatorId, prepared.to.hash).catch((err: unknown) => { deps.logger.warn({ err }, "claim link not created"); return null; }) : null;
      await deps.onBrandMessage?.({ userId: ctx.userId, workspaceId: ctx.workspaceId, approachId: prepared.approachId, text: input.message }).catch((err: unknown) => deps.logger.warn({ err }, "brand leakage log failed"));
      try {
        const mail = brandEmail({ brand: prepared.brand, subject: prepared.subject, body, hash: prepared.to.hash, token: prepared.token, first: true, files: prepared.files, claimUrl });
        await send({ workspaceId: ctx.workspaceId, files: prepared.files, messageId: prepared.messageId, to: prepared.to.value, hash: prepared.to.hash, token: prepared.token, subject: mail.subject, text: mail.text, html: mail.html, creator: prepared.name });
      } catch (err) {
        await deps.db.withTenant(tenant(ctx), async (tx) => {
          await deps.billing.engine.release(tx, ctx.workspaceId, prepared.reservationId, "Approach email could not be sent", actor(ctx));
          await tx.execute(sql`update wp.approaches set status = 'closed' where id = ${prepared.approachId}`);
          // A creator who joined the roster only for this email leaves it again.
          if (prepared.joined) await tx.execute(sql`delete from wp.campaign_creators where campaign_id = ${input.campaignId} and creator_id = ${input.creatorId} and workspace_id = ${ctx.workspaceId}`);
        });
        await giveBack(ctx);
        throw err;
      }
      await deps.db.withTenant(tenant(ctx), (tx) => deps.billing.engine.commit(tx, ctx.workspaceId, prepared.reservationId, actor(ctx)));
      return this.thread(ctx, prepared.approachId);
    },

    /**
     * Staff write to a creator from Creator Checks (owner, 6 Dec: "approach them … I can send email to them"). Sent from
     * the platform mailbox; replies come back to that mailbox (read in its inbox). Free, never through a customer account.
     */
    async staffSend(creatorId: string, subject: string, message: string): Promise<{ sent: true }> {
      if (!deps.provider || !deps.mailbox) throw new AppError("PROVIDER_UNAVAILABLE", "Sending emails is not set up yet.");
      const to = await deps.db.withSystem(async (tx) => {
        const [r] = await tx.execute<{ value_encrypted: string; value_hash: string }>(sql`select value_encrypted, value_hash from gcp.approach_recipient(${creatorId})`);
        if (!r) return null;
        const [sup] = await tx.execute<{ reason: string }>(sql`select reason from platform.email_suppressions where recipient_hash = ${r.value_hash}`);
        if (sup) throw new AppError("CONFLICT", "This creator asked not to receive emails through MUSHIN.", { reason: "recipient_suppressed" });
        return { value: decryptSecret(r.value_encrypted, deps.encryptionKey), hash: r.value_hash };
      });
      if (!to) throw new AppError("CONFLICT", "MUSHIN has no working email for this creator.", { reason: "no_email" });
      const teamMail = creatorTeamMessageEmail.render({ subject, message, unsubscribeUrl: unsubscribeUrl(to.hash) }, deps.appUrl);
      const name = await deps.db.withSystem((tx) => creatorName(tx as unknown as TenantTx, creatorId));
      const d = deliver(to.value, teamMail.subject, name);
      const result = await deps.provider.send({
        sendId: `staff-approach:${creatorId}:${randomBytes(8).toString("hex")}`,
        from: deps.from,
        replyTo: deps.mailbox,
        to: d.to,
        subject: d.subject,
        text: teamMail.text,
        html: teamMail.html,
        unsubscribeUrl: unsubscribeUrl(to.hash),
      });
      if (!result.ok) throw new AppError("PROVIDER_UNAVAILABLE", "The email could not be sent. Try again.");
      return { sent: true };
    },

    /** A follow-up in an existing conversation (free). */
    async reply(ctx: TenantContext, id: string, message: string, attachmentIds?: string[]): Promise<ApproachThread> {
      let body = "";
      const prepared = await deps.db.withTenant(tenant(ctx), async (tx) => {
        const [a] = await tx.execute<{ id: string; creator_id: string; reply_token: string; subject: string; status: string; campaign_name: string | null }>(sql`
          select a.id, a.creator_id, a.reply_token, a.subject, a.status, k.name campaign_name
          from wp.approaches a left join wp.campaigns k on k.id = a.campaign_id where a.id = ${id} and a.workspace_id = ${ctx.workspaceId}`);
        if (!a) throw new AppError("NOT_FOUND", "Conversation not found");
        if (a.status !== "open") throw new AppError("CONFLICT", "This conversation is closed.");
        const files = await attached(tx, ctx, attachmentIds);
        // A creator hidden, removed or flagged since the conversation began is not emailed again.
        if (!(await isVisibleCreator(tx, a.creator_id))) throw new AppError("CONFLICT", "This creator is no longer available on MUSHIN.", { reason: "creator_unavailable" });
        const to = await recipient(tx, a.creator_id);
        if (!to) throw new AppError("CONFLICT", "MUSHIN no longer has a working email for this creator.", { reason: "no_email" });
        await guardSend(tx, ctx, to.hash);
        const [ws] = await tx.execute<{ name: string }>(sql`select name from wp.workspaces where id = ${ctx.workspaceId}`);
        const name = await creatorName(tx, a.creator_id);
        body = hideContacts(fillTemplate(message, { creator_name: name, brand: (ws?.name ?? "").trim() || "A brand", campaign: a.campaign_name ?? "" }));
        const [m] = await tx.execute<{ id: string }>(sql`
          insert into wp.approach_messages (approach_id, workspace_id, direction, sent_by, body, status) values (${a.id}, ${ctx.workspaceId}, 'out', ${ctx.userId}, ${body}, 'requested') returning id`);
        await tx.execute(sql`update wp.approaches set last_message_at = now() where id = ${a.id}`);
        if (m && files.length > 0) await deps.files?.link(tx, ctx, m.id, files);
        return { messageId: m?.id ?? "", to, token: a.reply_token, subject: a.subject, brand: (ws?.name ?? "").trim() || "A brand", name, files };
      });
      await deps.onBrandMessage?.({ userId: ctx.userId, workspaceId: ctx.workspaceId, approachId: id, text: message }).catch((err: unknown) => deps.logger.warn({ err }, "brand leakage log failed"));
      try {
        const mail = brandEmail({ brand: prepared.brand, subject: prepared.subject, body, hash: prepared.to.hash, token: prepared.token, first: false, files: prepared.files });
        await send({ workspaceId: ctx.workspaceId, files: prepared.files, messageId: prepared.messageId, to: prepared.to.value, hash: prepared.to.hash, token: prepared.token, subject: mail.subject, text: mail.text, html: mail.html, creator: prepared.name });
      } catch (err) {
        // A follow-up that could not be sent does not count towards the plan's Approach emails (audit 7 Dec).
        await giveBack(ctx);
        throw err;
      }
      return this.thread(ctx, id);
    },

    now,
  };
}

export type ApproachService = ReturnType<typeof createApproachService>;
