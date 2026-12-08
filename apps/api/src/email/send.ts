import type { EmailProvider } from "@mushin/integrations";
import type { EmailTemplate } from "./define";

export type MushinEmailResult = { ok: true; messageId: string } | { ok: false; reason: string; retryable: boolean };

/**
 * Renders one template and sends it. Never throws: a failed or impossible send comes back as `{ ok: false }` and is
 * logged without the recipient's address, so a webhook or job that sends an email cannot crash on it.
 */
export async function sendMushinEmail<D>(
  provider: EmailProvider | null,
  template: EmailTemplate<D>,
  to: string,
  data: D,
  o: { from: string; appUrl: string; sendId: string; replyTo?: string; unsubscribeUrl?: string; log?: (fields: Record<string, unknown>, msg: string) => void },
): Promise<MushinEmailResult> {
  if (!provider) return { ok: false, reason: "email is off", retryable: false };
  try {
    const mail = template.render(data, o.appUrl);
    const r = await provider.send({ sendId: o.sendId, template: template.id, from: o.from, to, subject: mail.subject, text: mail.text, html: mail.html, unsubscribeUrl: o.unsubscribeUrl ?? o.appUrl, ...(o.replyTo ? { replyTo: o.replyTo } : {}) });
    if (!r.ok) o.log?.({ template: template.id, sendId: o.sendId, reason: r.reason }, "email not sent");
    return r.ok ? { ok: true, messageId: r.messageId } : { ok: false, reason: r.reason, retryable: r.retryable };
  } catch (err) {
    const reason = err instanceof Error ? err.message : "send failed";
    o.log?.({ template: template.id, sendId: o.sendId, reason }, "email not sent");
    return { ok: false, reason, retryable: true };
  }
}
