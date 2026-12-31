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
  inquiryId: z.uuid().nullable(),
  creatorId: z.uuid(),
  name: z.string(),
  handle: z.string().nullable(),
  platform: z.string().nullable(),
  status: z.enum(["not_sent", "sending", "sent", "failed", "replied", "priced"]),
  sentAt: z.string().nullable(),
  repliedAt: z.string().nullable(),
  hasReply: z.boolean(),
  reply: z.string().nullable(),
  ratePerVideoPkr: z.number().int().nullable(),
  publishedRateCount: z.number().int().nonnegative().default(0),
  draftRateCount: z.number().int().nonnegative().default(0),
  lastRateEmailSent: z.string().nullable().default(null),
});
export type RateInquiry = z.infer<typeof rateInquirySchema>;
export const rateInquiryListSchema = z.object({ inquiries: z.array(rateInquirySchema), canReadReplies: z.boolean().default(false) });
export const rateSendResultSchema = z.object({ sent: z.number().int(), failed: z.number().int(), remaining: z.number().int() });
export const rateQuestionSendInputSchema = z.object({
  creatorIds: z.array(z.uuid()).min(1).max(200),
  subject: z.string().trim().min(3).max(200),
  messageTemplate: z.string().trim().min(10).max(5000),
  includeRecentlyEmailed: z.boolean().default(false),
  includeAlreadyAsked: z.boolean().default(false),
});
export const rateQuestionPreviewSchema = z.object({
  recipients: z.array(z.object({ creatorId: z.uuid(), name: z.string(), platform: z.string().nullable(), handle: z.string().nullable(),
    subject: z.string(), message: z.string(), lastEmailedAt: z.string().nullable(), recentlyEmailed: z.boolean() })),
  skippedRecentlyEmailed: z.number().int().nonnegative(),
  skippedIneligible: z.number().int().nonnegative(),
});
export const creatorRateInputSchema = z.object({ ratePerVideoPkr: z.number().int().min(0).max(100000000).nullable() });
export const creatorRateSchema = z.object({
  id: z.uuid(), service: z.string(), amount: z.number().nonnegative(), amountLabel: z.string().nullable().default(null), currency: z.string().length(3),
  deliverables: z.string(), terms: z.string(), origin: z.enum(["admin", "creator", "legacy"]),
  publicationStatus: z.enum(["draft", "published", "archived"]), inquiryId: z.uuid().nullable(), updatedAt: z.string(),
});
export type CreatorRate = z.output<typeof creatorRateSchema>;
export const creatorRateInputV2Schema = z.object({
  id: z.uuid().nullable().optional(), origin: z.enum(["admin", "creator"]), service: z.string().trim().min(1).max(100),
  amount: z.number().min(0).max(100000000), amountLabel: z.string().trim().max(200).nullable().default(null), currency: z.string().trim().regex(/^[A-Z]{3}$/),
  deliverables: z.string().max(4000).default(""), terms: z.string().max(4000).default(""),
  internalNotes: z.string().max(4000).nullable().default(null), publicationStatus: z.enum(["draft", "published", "archived"]),
  inquiryId: z.uuid().nullable().default(null),
}).superRefine((v, ctx) => {
  if (v.origin === "creator" && (!v.inquiryId || v.internalNotes !== null)) ctx.addIssue({ code: "custom", message: "Creator-submitted rates need a rate inquiry and cannot contain internal notes." });
});
export const creatorRateListSchema = z.object({ rates: z.array(creatorRateSchema) });
export const creatorRateHistorySchema = z.object({ history: z.array(z.object({
  rateId: z.uuid(), action: z.enum(["insert", "update", "delete"]), snapshot: z.record(z.string(), z.unknown()),
  actorStaffId: z.uuid().nullable(), recordedAt: z.string(),
})) });
export const rateTargetSchema = z.object({
  creatorId: z.uuid(), name: z.string(), handle: z.string().nullable(), platform: z.string().nullable(),
  inquiryStatus: z.enum(["sending", "sent", "failed", "replied", "priced"]).nullable(),
  publishedRateCount: z.number().int(), draftRateCount: z.number().int(), lastCatalogueChange: z.string().nullable(), lastRateEmailSent: z.string().nullable(),
  lastCatalogueEmailStatus: z.enum(["sending", "sent", "failed", "unknown"]).nullable().default(null),
});
export const rateTargetsSchema = z.object({ targets: z.array(rateTargetSchema) });
export const rateCataloguePreviewSchema = z.object({
  previews: z.array(z.object({ creatorId: z.uuid(), name: z.string(), subject: z.string(), body: z.string(),
    rates: z.array(creatorRateSchema), snapshotHash: z.string().regex(/^[0-9a-f]{64}$/) })),
});
export const rateCatalogueSendsSchema = z.object({ sends: z.array(z.object({ id: z.uuid(), subject: z.string(), body: z.string(),
  ratesSnapshot: z.array(creatorRateSchema), status: z.enum(["sending", "sent", "failed", "unknown"]), providerMessageId: z.string().nullable(),
  errorCode: z.string().nullable(), createdAt: z.string(), sentAt: z.string().nullable() })) });
export const rateCatalogueSendInputSchema = z.object({ selections: z.array(z.object({
  creatorId: z.uuid(), snapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
})).min(1).max(100).refine((rows) => new Set(rows.map((r) => r.creatorId)).size === rows.length) });
export const rateCatalogueSendResultSchema = z.object({ sent: z.number().int(), failed: z.number().int(), stale: z.array(z.uuid()) });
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

/** Staff inbox (owner, 10 Dec): mail creators send back to MUSHIN, and staff replies. Never a brand's own conversation. */
export const inboxMessageSchema = z.object({
  id: z.uuid(),
  direction: z.enum(["in", "out"]),
  kind: z.enum(["rate_reply", "catalogue_reply", "other", "staff_reply"]),
  address: z.string(),
  addressHash: z.string(),
  fromName: z.string().nullable(),
  subject: z.string(),
  body: z.string(),
  creatorId: z.uuid().nullable(),
  creatorName: z.string().nullable(),
  ratePerVideoPkr: z.number().int().nullable(),
  receivedAt: z.string(),
  read: z.boolean(),
});
export type InboxMessage = z.output<typeof inboxMessageSchema>;
export const inboxMetadataSchema = z.object({
  id: z.uuid(), direction: z.enum(["in", "out"]), kind: z.enum(["rate_reply", "catalogue_reply", "other", "staff_reply"]),
  creatorId: z.uuid().nullable(), creatorName: z.string().nullable(), receivedAt: z.string(), read: z.boolean(),
});
export type InboxMetadata = z.output<typeof inboxMetadataSchema>;
/** The last mailbox read (owner, 31 Dec): when it happened, how many emails it filed, or why it failed. */
export const mailboxStatusSchema = z.object({ setUp: z.boolean(), readAt: z.string().nullable(), ok: z.boolean(), filed: z.number().int().nonnegative(), problem: z.string().max(300).nullable() });
export const inboxListSchema = z.object({ messages: z.array(inboxMetadataSchema), canReadContent: z.boolean(), mailbox: mailboxStatusSchema.nullable().optional() });
export const inboxDetailSchema = z.object({ message: inboxMessageSchema });
export const inboxReplyInputSchema = z.object({ message: z.string().trim().min(1).max(5000) });
