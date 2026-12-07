import { z } from "zod";

/**
 * Approach (owner, 6 Dec): a customer writes to a creator through MUSHIN; replies come back into the conversation. No
 * address of either side is ever part of these shapes.
 */
export const approachStartSchema = z.object({
  creatorId: z.uuid(),
  /** The campaign this conversation belongs to (owner, 7 Dec: messages live in campaigns). */
  campaignId: z.uuid(),
  message: z.string().trim().min(20, "Write at least a couple of sentences.").max(5000),
  confirmedCost: z.number().int().min(0),
});
export const approachReplySchema = z.object({ message: z.string().trim().min(1).max(5000) });

export const approachMessageSchema = z.object({
  id: z.uuid(),
  direction: z.enum(["out", "in"]),
  body: z.string(),
  status: z.enum(["requested", "sent", "failed", "received"]),
  failureReason: z.string().nullable(),
  sentBy: z.string().nullable(),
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
