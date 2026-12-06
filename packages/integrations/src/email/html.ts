/**
 * The one HTML design every MUSHIN email uses (owner, 6 Dec: "how they will look in the inbox"). A centred 600px white
 * card on a light grey page: logo, optional badge, heading, short text, optional detail rows / quote / code box, one
 * button, and a small footer. Table layout and inline styles only, because Gmail and Outlook drop <style> blocks and
 * flexbox. Every value is escaped; links must be http(s) or mailto.
 */
export type EmailBadge = { text: string; tone?: "neutral" | "danger" | "warning" | "info" };
export type EmailContent = {
  /** Base URL of the app; the logo is served from it. */
  appUrl: string;
  /** Short line shown by mail apps next to the subject. */
  preheader?: string;
  badges?: EmailBadge[];
  heading: string;
  /** Text above the details; each entry is one paragraph. */
  paragraphs?: string[];
  details?: { label: string; value: string; tone?: "danger" | "accent" }[];
  quote?: { label: string; text: string };
  /** A one-time code shown large. */
  code?: string;
  /** A short boxed note under the text. */
  note?: string;
  button?: { label: string; url: string; tone?: "primary" | "accent" };
  /** Small grey lines under the button (e.g. "If you did not ask for this, ignore this email."). */
  after?: string[];
  /** Footer: a settings link for optional emails, or plain lines for required ones. */
  footer?: { settingsUrl?: string; lines?: string[]; unsubscribe?: { label: string; url: string } };
};

const NAVY = "#131b2e";
const TEAL = "#00687a";
const TEXT = "#45464d";
const MUTED = "#76777d";
const LINE = "#e0e3e5";
const FONT = "'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
const safeUrl = (u: string) => (/^(https?:\/\/|mailto:)/i.test(u) ? escapeHtml(u) : "#");
/** Keeps the line breaks of plain text. */
const multiline = (s: string) => escapeHtml(s).replace(/\r?\n/g, "<br>");

const BADGE: Record<NonNullable<EmailBadge["tone"]>, [string, string]> = {
  neutral: ["#f2f4f6", "#45464d"],
  danger: ["#ffdad6", "#93000a"],
  warning: ["#fef3c7", "#92400e"],
  info: ["#acedff", "#004e5c"],
};

export function renderEmailHtml(c: EmailContent): string {
  const base = c.appUrl.replace(/\/+$/, "");
  const p = (html: string, extra = "") => `<p style="margin:0 0 14px;font-family:${FONT};font-size:15px;line-height:24px;color:${TEXT};${extra}">${html}</p>`;
  const parts: string[] = [];

  parts.push(`<tr><td align="center" style="padding:0 0 28px;">
    <img src="${safeUrl(`${base}/mushin-logo-64.png`)}" width="36" height="36" alt="" style="display:block;border:0;width:36px;height:36px;margin:0 auto 8px;">
    <div style="font-family:${FONT};font-size:17px;font-weight:700;letter-spacing:-0.01em;color:${NAVY};">MUSHIN</div>
  </td></tr>`);

  if (c.badges?.length) {
    const pills = c.badges
      .map((b) => {
        const [bg, fg] = BADGE[b.tone ?? "neutral"];
        return `<span style="display:inline-block;margin:0 3px 6px;padding:4px 12px;border-radius:999px;background:${bg};color:${fg};font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">${escapeHtml(b.text)}</span>`;
      })
      .join("");
    parts.push(`<tr><td align="center" style="padding:0 0 12px;">${pills}</td></tr>`);
  }

  parts.push(`<tr><td align="center" style="padding:0 0 14px;font-family:${FONT};font-size:24px;line-height:32px;font-weight:700;letter-spacing:-0.02em;color:${NAVY};">${escapeHtml(c.heading)}</td></tr>`);

  if (c.paragraphs?.length) parts.push(`<tr><td align="center" style="padding:0 8px 10px;">${c.paragraphs.map((x) => p(multiline(x))).join("")}</td></tr>`);

  if (c.code) {
    parts.push(`<tr><td align="center" style="padding:4px 0 22px;">
      <div style="display:inline-block;padding:16px 32px;border:1px solid ${LINE};border-radius:12px;background:#f2f4f6;font-family:${FONT};font-size:32px;line-height:40px;font-weight:700;letter-spacing:0.18em;color:${NAVY};">${escapeHtml(c.code)}</div>
    </td></tr>`);
  }

  if (c.details?.length) {
    const details = c.details;
    const rows = details
      .map((d, i) => {
        const color = d.tone === "danger" ? "#ba1a1a" : d.tone === "accent" ? TEAL : "#191c1e";
        const border = i === details.length - 1 ? "" : `border-bottom:1px solid ${LINE};`;
        return `<tr>
          <td align="left" style="padding:10px 0;${border}font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${TEXT};vertical-align:top;">${escapeHtml(d.label)}</td>
          <td align="right" style="padding:10px 0 10px 16px;${border}font-family:${FONT};font-size:14px;font-weight:600;color:${color};">${multiline(d.value)}</td>
        </tr>`;
      })
      .join("");
    parts.push(`<tr><td style="padding:0 0 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f9fb;border:1px solid ${LINE};border-radius:12px;"><tr><td style="padding:10px 20px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table></td></tr></table></td></tr>`);
  }

  if (c.quote) {
    parts.push(`<tr><td style="padding:0 0 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f9fb;border:1px solid ${LINE};border-left:3px solid ${TEAL};border-radius:0 10px 10px 0;"><tr><td align="left" style="padding:14px 18px;text-align:left;">
      <div style="font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${TEXT};margin:0 0 6px;">${escapeHtml(c.quote.label)}</div>
      <div style="font-family:${FONT};font-size:14px;line-height:22px;color:#191c1e;">${multiline(c.quote.text)}</div>
    </td></tr></table></td></tr>`);
  }

  if (c.note) {
    parts.push(`<tr><td style="padding:0 0 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f4f6;border:1px solid ${LINE};border-radius:10px;"><tr><td align="left" style="padding:12px 16px;text-align:left;font-family:${FONT};font-size:13px;line-height:20px;color:${TEXT};">${multiline(c.note)}</td></tr></table></td></tr>`);
  }

  if (c.button) {
    const bg = c.button.tone === "accent" ? TEAL : NAVY;
    parts.push(`<tr><td align="center" style="padding:4px 0 26px;">
      <a href="${safeUrl(c.button.url)}" target="_blank" style="display:inline-block;padding:13px 28px;border-radius:999px;background:${bg};color:#ffffff;font-family:${FONT};font-size:14px;font-weight:600;text-decoration:none;">${escapeHtml(c.button.label)}</a>
    </td></tr>`);
  }

  if (c.after?.length) parts.push(`<tr><td align="center" style="padding:0 8px 18px;">${c.after.map((x) => p(multiline(x), `font-size:13px;line-height:20px;color:${MUTED};`)).join("")}</td></tr>`);

  const foot: string[] = [];
  for (const line of c.footer?.lines ?? []) foot.push(escapeHtml(line));
  if (c.footer?.unsubscribe) foot.push(`<a href="${safeUrl(c.footer.unsubscribe.url)}" style="color:${TEAL};text-decoration:underline;">${escapeHtml(c.footer.unsubscribe.label)}</a>`);
  if (c.footer?.settingsUrl) foot.push(`Turn these emails off in <a href="${safeUrl(c.footer.settingsUrl)}" style="color:${MUTED};text-decoration:underline;">Settings</a>`);
  if (foot.length) {
    parts.push(`<tr><td align="center" style="padding:22px 0 0;border-top:1px solid ${LINE};font-family:${FONT};font-size:12px;line-height:20px;color:${MUTED};">${foot.join("<br>")}</td></tr>`);
  }

  const pre = c.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(c.preheader)}</div>`
    : "";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(c.heading)}</title></head>
<body style="margin:0;padding:0;background:#f7f9fb;">${pre}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f9fb;"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #c6c6cd;border-radius:16px;">
<tr><td style="padding:40px 36px 30px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="text-align:center;">
${parts.join("\n")}
</table></td></tr></table>
</td></tr></table>
</body></html>`;
}
