import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createTransport } from "nodemailer";
import type { NotifyEmailConfig } from "@mushin/core";
import { WebhookSignatureError } from "../payments/signature";

/**
 * Outreach email providers (owner decision 2026-10-16). The mock records the request and delivers nothing; Resend
 * sends for real and is used only when OUTREACH_EMAIL_MODE=resend, which needs the owner's authorisation. Neither
 * adapter claims delivery: `accepted` means the provider took the message; delivery comes from signed webhooks.
 */
export type OutboundEmail = {
  /** Used as the provider idempotency key, so a retry of the same send is never sent twice. */
  sendId: string;
  from: string;
  /** Where replies go: the sending person's own address (never Roster's mailbox). */
  replyTo?: string;
  to: string;
  subject: string;
  text: string;
  /** The designed version (renderEmailHtml); mail apps show it, and fall back to `text`. */
  html?: string;
  /** One-click unsubscribe (RFC 8058 List-Unsubscribe headers). */
  unsubscribeUrl: string;
  /** Which email this is, for the send log (owner, 8 Dec); unset = the part of sendId before the first ":". */
  template?: string;
  /** Files sent with the email (Approach, owner 9 Dec); already checked by MUSHIN, at most 5 MB in all. */
  attachments?: EmailAttachment[];
};
export type EmailAttachment = { fileName: string; contentType: string; content: Uint8Array };
export type SendResult = { ok: true; messageId: string } | { ok: false; reason: string; retryable: boolean };

export interface EmailProvider {
  readonly mode: "test" | "resend" | "smtp";
  send(email: OutboundEmail): Promise<SendResult>;
}

/** Test mode: nothing leaves this machine. `sent` holds what would have been sent (for tests). */
export class MockEmailProvider implements EmailProvider {
  readonly mode = "test" as const;
  readonly sent: OutboundEmail[] = [];
  /** Lets a test make the provider refuse the next send. */
  failNext: string | null = null;

  async send(email: OutboundEmail): Promise<SendResult> {
    if (this.failNext) {
      const reason = this.failNext;
      this.failNext = null;
      return { ok: false, reason, retryable: false };
    }
    this.sent.push(email);
    return { ok: true, messageId: `mock_${randomUUID()}` };
  }
}

const RESEND_URL = "https://api.resend.com/emails";

/** Resend REST adapter. Not exercised against the real service until the owner configures and authorises it. */
export class ResendEmailProvider implements EmailProvider {
  readonly mode = "resend" as const;
  constructor(private readonly o: { apiKey: string; timeoutMs?: number; fetch?: typeof fetch }) {}

  async send(email: OutboundEmail): Promise<SendResult> {
    const doFetch = this.o.fetch ?? fetch;
    let res: Response;
    try {
      res = await doFetch(RESEND_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${this.o.apiKey}`, "content-type": "application/json", "idempotency-key": email.sendId },
        body: JSON.stringify({
          from: email.from,
          to: [email.to],
          ...(email.replyTo ? { reply_to: [email.replyTo] } : {}),
          subject: email.subject,
          text: email.text,
          ...(email.html ? { html: email.html } : {}),
          ...(email.attachments?.length
            ? { attachments: email.attachments.map((a) => ({ filename: a.fileName, content: Buffer.from(a.content).toString("base64"), content_type: a.contentType })) }
            : {}),
          headers: { "List-Unsubscribe": `<${email.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
        }),
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 15_000),
      });
    } catch {
      return { ok: false, reason: "provider_unreachable", retryable: true };
    }
    const body = (await res.json().catch(() => null)) as { id?: unknown; name?: unknown; message?: unknown } | null;
    if (res.ok && typeof body?.id === "string") return { ok: true, messageId: body.id };
    // Resend's own sentence says what to fix ("The x domain is not verified", "Invalid `from` field"), so it is kept.
    const name = typeof body?.name === "string" ? body.name.slice(0, 80) : `http_${res.status}`;
    const message = typeof body?.message === "string" ? `: ${body.message.replace(/\s+/g, " ").slice(0, 300)}` : "";
    return { ok: false, reason: `${name}${message}`, retryable: res.status === 429 || res.status >= 500 };
  }
}

// ── Webhooks (Resend signs with Svix: id.timestamp.body, HMAC-SHA256, base64 secret after "whsec_") ──────────────
/** A mailbox over SMTP (owner, 1 Dec: Gmail with an app password until MUSHIN has its own domain). */
type SmtpTransport = { sendMail(m: Record<string, unknown>): Promise<{ messageId?: string }> };
export class SmtpEmailProvider implements EmailProvider {
  readonly mode = "smtp" as const;
  private readonly transport: SmtpTransport;
  constructor(o: { host: string; port: number; user: string; pass: string; transport?: SmtpTransport }) {
    this.transport =
      o.transport ??
      (createTransport({ host: o.host, port: o.port, secure: o.port === 465, auth: { user: o.user, pass: o.pass }, connectionTimeout: 15_000, socketTimeout: 20_000 }) as unknown as SmtpTransport);
  }

  async send(email: OutboundEmail): Promise<SendResult> {
    try {
      const info = await this.transport.sendMail({
        from: email.from,
        to: email.to,
        ...(email.replyTo ? { replyTo: email.replyTo } : {}),
        subject: email.subject,
        text: email.text,
        ...(email.html ? { html: email.html } : {}),
        ...(email.attachments?.length ? { attachments: email.attachments.map((a) => ({ filename: a.fileName, content: Buffer.from(a.content), contentType: a.contentType })) } : {}),
        // A stable id per send, so a mail client can tell a retry from a new message.
        messageId: `<${email.sendId.replace(/[^A-Za-z0-9._-]/g, "-")}@mushin.notify>`,
        headers: { "List-Unsubscribe": `<${email.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      });
      return { ok: true, messageId: info.messageId ?? email.sendId };
    } catch (err) {
      const code = (err as { responseCode?: number; code?: string }).responseCode;
      // 5xx from the server is a refusal (bad address, wrong password); anything else (timeout, 4xx) may pass later.
      return { ok: false, reason: err instanceof Error ? err.message.slice(0, 200) : "SMTP send failed", retryable: !(typeof code === "number" && code >= 500) };
    }
  }
}

/** The notification email provider for a configuration (null when emails are off). */
export function notifyEmailProvider(c: NotifyEmailConfig): EmailProvider | null {
  if (c.mode === "off") return null;
  const p: EmailProvider = c.mode === "resend" ? new ResendEmailProvider({ apiKey: c.apiKey }) : c.mode === "smtp" ? new SmtpEmailProvider(c) : new MockEmailProvider();
  const replyTo = c.replyTo;
  // A configured reply-to (owner, 8 Dec) applies to every email that does not name its own.
  return replyTo ? { mode: p.mode, send: (email) => p.send(email.replyTo ? email : { ...email, replyTo }) } : p;
}

export const EMAIL_WEBHOOK_TOLERANCE_SECONDS = 300;
type Headers = { id?: string; timestamp?: string; signature?: string };

const svixSignature = (secret: string, id: string, ts: string, body: string) =>
  createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${ts}.${body}`).digest("base64");

export function signEmailWebhook(secret: string, id: string, body: string, at: Date): Required<Headers> {
  const timestamp = String(Math.floor(at.getTime() / 1000));
  return { id, timestamp, signature: `v1,${svixSignature(secret, id, timestamp, body)}` };
}

export function verifyEmailWebhook(h: Headers, body: string, secret: string, now: Date, toleranceSeconds = EMAIL_WEBHOOK_TOLERANCE_SECONDS): void {
  if (!h.id || !h.timestamp || !h.signature) throw new WebhookSignatureError("missing webhook signature headers");
  if (!/^\d{1,12}$/.test(h.timestamp)) throw new WebhookSignatureError("malformed webhook timestamp");
  if (Math.abs(now.getTime() / 1000 - Number(h.timestamp)) > toleranceSeconds) throw new WebhookSignatureError("stale webhook timestamp");
  const expected = Buffer.from(svixSignature(secret, h.id, h.timestamp, body), "base64");
  const ok = h.signature.split(" ").some((part) => {
    const [version, sig] = part.split(",", 2);
    if (version !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  if (!ok) throw new WebhookSignatureError("webhook signature does not match");
}

export type EmailEvent = { messageId: string; status: "delivered" | "bounced" | "complained"; type: string } | { ignored: string };

/** The provider events that change a send's status; anything else (sent, opened, clicked, delayed) is ignored. */
export function parseEmailEvent(payload: unknown): EmailEvent {
  const p = payload as { type?: unknown; data?: { email_id?: unknown } } | null;
  const type = typeof p?.type === "string" ? p.type : "unknown";
  const messageId = typeof p?.data?.email_id === "string" ? p.data.email_id : null;
  const status = type === "email.delivered" ? "delivered" : type === "email.bounced" ? "bounced" : type === "email.complained" ? "complained" : null;
  if (!status || !messageId) return { ignored: type };
  return { messageId, status, type };
}
export * from "./inbox";
export * from "./html";
export * from "./gmail-watch";
