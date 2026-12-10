import { z } from "zod";

/**
 * Approach (owner, 6 Dec): a customer writes to a creator through MUSHIN; replies come back into the conversation. No
 * address of either side is ever part of these shapes.
 */
/**
 * Attachments (owner, 9 Dec): JPG, PNG, WebP or PDF, at most 3 files and 5 MB in all per email. A file is uploaded
 * first (checked by MUSHIN), then named by id when sending; the same file can go with several emails.
 */
export const APPROACH_MAX_FILES = 3;
export const APPROACH_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const approachFileTypeSchema = z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
export const approachFileSchema = z.object({ id: z.uuid(), fileName: z.string(), contentType: approachFileTypeSchema, sizeBytes: z.number().int().nullable() });
export const approachFileRequestSchema = z.object({ fileName: z.string().trim().min(1).max(200), contentType: z.string().max(100), sizeBytes: z.number().int() });
export const approachFileUploadSchema = z.object({ file: approachFileSchema, uploadUrl: z.string() });
export const approachFileDownloadSchema = z.object({ url: z.string(), expiresInSeconds: z.number().int() });
export type ApproachFile = z.infer<typeof approachFileSchema>;
const attachmentIds = z.array(z.uuid()).max(APPROACH_MAX_FILES, `Attach at most ${APPROACH_MAX_FILES} files.`).default([]);

export const approachStartSchema = z.object({
  creatorId: z.uuid(),
  /** The campaign this conversation belongs to (owner, 7 Dec: messages live in campaigns). */
  campaignId: z.uuid(),
  message: z.string().trim().min(20, "Write at least a couple of sentences.").max(5000),
  confirmedCost: z.number().int().min(0),
  attachmentIds,
});
export const approachReplySchema = z.object({ message: z.string().trim().min(1).max(5000), attachmentIds });

export const approachMessageSchema = z.object({
  id: z.uuid(),
  direction: z.enum(["out", "in"]),
  body: z.string(),
  status: z.enum(["requested", "sent", "failed", "received"]),
  failureReason: z.string().nullable(),
  sentBy: z.string().nullable(),
  attachments: z.array(approachFileSchema).default([]),
  createdAt: z.iso.datetime(),
});
export const approachSummarySchema = z.object({
  id: z.uuid(),
  creator: z.object({ id: z.uuid(), name: z.string(), handle: z.string().nullable(), platform: z.string().nullable(), avatarUrl: z.string().nullable() }),
  subject: z.string(),
  campaign: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  status: z.enum(["open", "closed"]),
  unreadReplies: z.number().int().nonnegative(),
  lastMessageAt: z.iso.datetime(),
  lastPreview: z.string(),
  createdAt: z.iso.datetime(),
});
export const approachListQuerySchema = z.object({ campaignId: z.union([z.uuid(), z.literal("none")]).optional() });
export const approachListSchema = z.object({ approaches: z.array(approachSummarySchema), sending: z.enum(["on", "off"]) });
export const approachThreadSchema = approachSummarySchema.extend({ messages: z.array(approachMessageSchema) });
/** The Messages page asks MUSHIN to read the mailbox for replies (live, 9 Dec); `checked` is false when there is no mailbox. */
export const approachCheckSchema = z.object({ checked: z.boolean() });

/** Rate questions (owner, 10 Dec): each creator MUSHIN asked for their price for one video, their reply and the price set. */
export const rateInquirySchema = z.object({
  creatorId: z.uuid(),
  name: z.string(),
  handle: z.string().nullable(),
  platform: z.string().nullable(),
  status: z.enum(["sending", "sent", "failed", "replied", "priced"]),
  sentAt: z.string(),
  repliedAt: z.string().nullable(),
  reply: z.string().nullable(),
  ratePerVideoPkr: z.number().int().nullable(),
});
export type RateInquiry = z.infer<typeof rateInquirySchema>;
export const rateInquiryListSchema = z.object({ inquiries: z.array(rateInquirySchema) });
export const rateSendResultSchema = z.object({ sent: z.number().int(), failed: z.number().int(), remaining: z.number().int() });
export const creatorRateInputSchema = z.object({ ratePerVideoPkr: z.number().int().min(0).max(100000000).nullable() });
export type ApproachSummary = z.infer<typeof approachSummarySchema>;
export type ApproachThread = z.infer<typeof approachThreadSchema>;

/**
 * Outreach templates (owner, 7 Dec): reusable messages. {creator_name}, {brand} and {campaign} are filled in for each
 * creator when the message is sent.
 */
export const TEMPLATE_FIELDS = ["creator_name", "brand", "campaign"] as const;
export const messageTemplateInputSchema = z.object({
  name: z.string().trim().min(1, "Give the template a name.").max(80),
  body: z.string().trim().min(20, "Write at least a couple of sentences.").max(5000),
});
export const messageTemplateSchema = messageTemplateInputSchema.extend({ id: z.uuid(), updatedAt: z.iso.datetime() });
export const messageTemplateListSchema = z.object({ templates: z.array(messageTemplateSchema) });
export type MessageTemplate = z.infer<typeof messageTemplateSchema>;

/** Fills {creator_name}, {brand} and {campaign}; any other braces are left as written. */
export function fillTemplate(text: string, values: { creator_name: string; brand: string; campaign: string }): string {
  return text.replace(/{(creator_name|brand|campaign)}/g, (_, k: keyof typeof values) => values[k]);
}
