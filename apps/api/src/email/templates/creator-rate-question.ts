import { defineEmail } from "../define";

export type CreatorRateQuestionData = { name: string; platform: string; handle: string; replyMailto: string | null; unsubscribeUrl: string };

const PLATFORM: Record<string, string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" };
const VIDEO: Record<string, string> = { instagram: "Reel", tiktok: "TikTok video", youtube: "YouTube video" };

/**
 * MUSHIN asks a creator their price for one video (owner, 10 Dec). Sent once per creator; the reply comes back to MUSHIN
 * under a per-creator reply address, and staff put the price on the creator's MUSHIN profile.
 */
export const creatorRateQuestionEmail = defineEmail<CreatorRateQuestionData>({
  id: "creator_rate_question",
  name: "Rate question to a creator",
  audience: "creator",
  when: "Staff send the one-time question asking each creator their price for one video.",
  sample: { name: "Ayesha", platform: "instagram", handle: "ayeshabakes", replyMailto: "mailto:reply+sample@mushin.site", unsubscribeUrl: "https://mushin.site/#/unsubscribe/sample" },
  subject: () => "Quick question: your rate for one video",
  text: (d) => {
    const p = PLATFORM[d.platform] ?? d.platform;
    return [
      `Hi ${d.name},`,
      "",
      `MUSHIN is a platform where brands in Pakistan find creators to work with. Your ${p} profile (@${d.handle.replace(/^@/, "")}) is listed on MUSHIN.`,
      "",
      `Brands often ask what a creator charges. What is your usual price for one ${VIDEO[d.platform] ?? "video"}?`,
      "",
      "Just reply to this email with your rate in PKR. We will show it on your MUSHIN profile so brands know before they contact you.",
      "",
      "—",
      "Sent by the MUSHIN team. MUSHIN Technologies · Karachi, Pakistan",
      `To stop receiving emails from MUSHIN: ${d.unsubscribeUrl}`,
    ].join("\n");
  },
  content: (d) => {
    const p = PLATFORM[d.platform] ?? d.platform;
    return {
      preheader: "Reply with your price for one video, in PKR.",
      badges: [{ text: "From the MUSHIN team", tone: "info" }],
      heading: "Quick question: your rate for one video",
      paragraphs: [
        `Hi ${d.name},`,
        `MUSHIN is a platform where brands in Pakistan find creators to work with. Your ${p} profile (@${d.handle.replace(/^@/, "")}) is listed on MUSHIN.`,
        `Brands often ask what a creator charges. What is your usual price for one ${VIDEO[d.platform] ?? "video"}?`,
      ],
      note: "Just reply to this email with your rate in PKR. We will show it on your MUSHIN profile so brands know before they contact you.",
      ...(d.replyMailto ? { button: { label: "Reply with my rate", url: d.replyMailto, tone: "accent" as const } } : {}),
      footer: { lines: ["Sent by the MUSHIN team.", "MUSHIN Technologies · Karachi, Pakistan"], unsubscribe: { label: "Stop receiving emails from MUSHIN", url: d.unsubscribeUrl } },
    };
  },
});
