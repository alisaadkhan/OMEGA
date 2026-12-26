import { escapeHtml } from "@mushin/integrations";
import { defineEmail } from "../define";

/** First line of a brand's first message: why the creator is getting it. */
export const APPROACH_INTRO = "On MUSHIN, a brand has chosen you to work with them. Read the email below and reply to it only.";

export type CreatorApproachData = {
  brand: string;
  subject: string;
  body: string;
  /** The brand's first message (the intro is shown) or a follow-up in the same conversation. */
  first: boolean;
  unsubscribeUrl: string;
  /** The relay address the creator replies to (owner: neither side sees the other's email). */
  replyMailto: string | null;
  /** Files attached to this email (owner, 9 Dec), listed in it as well. */
  files?: { fileName: string; contentType: string; sizeBytes: number | null }[];
  /** "Claim your MUSHIN profile" link (Stage 2; only with CREATOR_CLAIM_LINKS on, first message only). */
  claimUrl?: string | null;
};

const CLAIM_LINE = "Is this your account? Claim your free MUSHIN creator profile to manage your rates, audience details and portfolio:";

const INK = "#0A0F24";
const BODY = "#475569";
const MUTED = "#64748B";
const LINE = "#E2E8F0";
const FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const safeUrl = (u: string) => (/^(https?:\/\/|mailto:)/i.test(u) ? escapeHtml(u) : "#");
const size = (n: number | null) => (n == null ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const kind = (t: string) => (t === "application/pdf" ? "PDF" : t === "image/png" ? "PNG" : t === "image/webp" ? "WEBP" : "JPG");

/**
 * The owner's creator email design (10 Dec): left-aligned card with the logo, "Sent via MUSHIN on behalf of <brand>",
 * the brand's own message, the attached files, a note that replying reaches the brand, a cyan reply button and the
 * footer. Tables and inline styles only (Gmail and Outlook drop <style>, flexbox and SVG); every value is escaped.
 */
function approachHtml(d: CreatorApproachData, appUrl: string): string {
  const base = appUrl.replace(/\/+$/, "");
  const brand = escapeHtml(d.brand);
  const heading = d.first ? `Campaign collaboration inquiry from ${d.brand}` : `${d.brand} wrote again`;
  const paragraphs = d.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:25px;color:${BODY};">${escapeHtml(p).replace(/\r?\n/g, "<br>")}</p>`).join("");
  const files = d.files ?? [];
  const fileRows = files.map((f) => `<tr><td style="padding:0 0 10px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8FAFC;border:1px solid ${LINE};border-radius:12px;"><tr>
      <td width="52" style="padding:12px 0 12px 16px;vertical-align:middle;"><span style="display:inline-block;padding:4px 8px;border-radius:8px;background:#FFF1F2;border:1px solid #FECDD3;color:#E11D48;font-family:${FONT};font-size:10px;font-weight:800;letter-spacing:0.06em;">${kind(f.contentType)}</span></td>
      <td style="padding:12px 16px 12px 10px;vertical-align:middle;font-family:${FONT};"><div style="font-size:13px;font-weight:700;color:${INK};word-break:break-all;">${escapeHtml(f.fileName)}</div>${f.sizeBytes != null ? `<div style="font-size:12px;color:${MUTED};margin-top:2px;">${size(f.sizeBytes)} · attached to this email</div>` : ""}</td>
    </tr></table></td></tr>`).join("");
  const attachments = files.length
    ? `<tr><td style="padding:12px 0 0;"><div style="font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${MUTED};margin:0 0 10px;">Attachments (${files.length})</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${fileRows}</table></td></tr>`
    : "";
  const button = d.replyMailto
    ? `<tr><td style="padding:24px 0 0;"><a href="${safeUrl(d.replyMailto)}" target="_blank" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#38BDF8;color:${INK};font-family:${FONT};font-size:14px;font-weight:800;text-decoration:none;">Reply to ${brand} &#8617;</a></td></tr>`
    : "";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(d.first ? d.subject : `Re: ${d.subject}`)}</title></head>
<body style="margin:0;padding:0;background:#F8FAFC;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(d.body.slice(0, 120))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8FAFC;"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border:1px solid ${LINE};border-radius:16px;"><tr><td style="padding:40px 36px 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:0 0 26px;border-bottom:1px solid ${LINE};">
  <img src="${safeUrl(`${base}/mushin-logo-64.png`)}" width="44" height="44" alt="MUSHIN" style="display:block;border:0;width:44px;height:44px;margin:0 auto;">
  <p style="margin:10px 0 0;font-family:${FONT};font-size:12.5px;color:${BODY};">Sent via <strong style="color:${INK};">MUSHIN</strong> on behalf of <strong style="color:${INK};">${brand}</strong></p>
</td></tr>
<tr><td style="padding:28px 0 0;">
  <h1 style="margin:0 0 20px;font-family:${FONT};font-size:24px;line-height:31px;font-weight:800;letter-spacing:-0.01em;color:${INK};">${escapeHtml(heading)}</h1>
  ${d.first ? `<p style="margin:0 0 16px;font-family:${FONT};font-size:13px;line-height:20px;color:${MUTED};">${escapeHtml(APPROACH_INTRO)}</p>` : ""}
  ${paragraphs}
</td></tr>
${attachments}
<tr><td style="padding:16px 0 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F9;border:1px solid ${LINE};border-radius:12px;"><tr>
  <td width="40" style="padding:14px 0 14px 14px;vertical-align:middle;"><span style="display:inline-block;width:22px;height:22px;line-height:22px;border-radius:999px;border:2px solid #0284C7;color:#0284C7;text-align:center;font-family:${FONT};font-size:12px;font-weight:800;">i</span></td>
  <td style="padding:14px 14px 14px 8px;vertical-align:middle;font-family:${FONT};font-size:13px;line-height:19px;color:${BODY};">Replying to this email sends your message directly to <strong style="color:${INK};">${brand}</strong>. Neither side sees the other's email address.</td>
</tr></table></td></tr>
${button}
${d.claimUrl ? `<tr><td style="padding:20px 0 0;font-family:${FONT};font-size:13px;line-height:20px;color:${BODY};">${escapeHtml(CLAIM_LINE)} <a href="${safeUrl(d.claimUrl)}" target="_blank" style="color:#0E7490;font-weight:700;">Claim my profile</a></td></tr>` : ""}
<tr><td align="center" style="padding:32px 0 0;"><div style="border-top:1px solid ${LINE};padding:24px 0 0;font-family:${FONT};font-size:12px;line-height:20px;color:${MUTED};">
  MUSHIN Technologies &middot; Karachi, Pakistan<br>
  <a href="${safeUrl(d.unsubscribeUrl)}" style="color:#0891B2;font-weight:700;text-decoration:none;">Unsubscribe from brand messages</a>
</div></td></tr>
</table>
</td></tr></table>
</td></tr></table>
</body></html>`;
}

/**
 * A brand's collaboration message to a creator (Approach). Relayed: the reply goes to MUSHIN's mailbox with a per-thread
 * token and is passed back to the brand; no email address is shown either way (owner, 7 Dec: no replyTo to the brand).
 */
export const creatorApproachEmail = defineEmail<CreatorApproachData>({
  id: "creator_approach",
  name: "Brand message to a creator (Approach)",
  audience: "creator",
  when: "A brand writes to a creator from Approach, or follows up in the same conversation.",
  sample: { brand: "Lahore Bakes", subject: "Lahore Bakes wants to work with you", body: "Hi Ayesha,\n\nWe love your food reels and would like to work with you on our Eid range. Are you open to a paid post?", first: true, unsubscribeUrl: "https://mushin.site/#/unsubscribe/sample", replyMailto: "mailto:reply+sample@mushin.site", files: [{ fileName: "Eid_Campaign_Brief.pdf", contentType: "application/pdf", sizeBytes: 430080 }] },
  subject: (d) => (d.first ? d.subject : `Re: ${d.subject}`).slice(0, 200),
  html: approachHtml,
  text: (d) => {
    const attached = d.files?.length ? ["", `Attached: ${d.files.map((f) => f.fileName).join(", ")}`] : [];
    const claim = d.claimUrl ? ["", CLAIM_LINE, d.claimUrl] : [];
    const footer = [...attached, ...claim, "", "—", `Sent through MUSHIN on behalf of ${d.brand}. Reply to this email to answer them; MUSHIN passes your reply on.`, "MUSHIN Technologies · Karachi, Pakistan", `To stop receiving emails sent through MUSHIN: ${d.unsubscribeUrl}`];
    return (d.first ? [APPROACH_INTRO, "", `— Message from ${d.brand} —`, "", d.body, ...footer] : [d.body, ...footer]).join("\n");
  },
  content: (d) => ({
    preheader: d.body.slice(0, 120),
    badges: [{ text: `Sent through MUSHIN for ${d.brand}`, tone: "info" }],
    heading: d.first ? d.subject : `${d.brand} wrote again`,
    ...(d.first ? { paragraphs: [APPROACH_INTRO] } : {}),
    quote: { label: `Message from ${d.brand}`, text: d.body },
    note: `Reply to this email to answer ${d.brand}. MUSHIN passes your reply on; neither side sees the other's email address.`,
    ...(d.replyMailto ? { button: { label: `Reply to ${d.brand}`, url: d.replyMailto, tone: "accent" as const } } : {}),
    footer: { lines: [`Sent through MUSHIN on behalf of ${d.brand}.`], unsubscribe: { label: "Stop receiving emails sent through MUSHIN", url: d.unsubscribeUrl } },
  }),
});
