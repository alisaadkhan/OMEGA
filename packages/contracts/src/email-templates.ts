import { z } from "zod";

/** Staff email preview (owner, 8 Dec): every email template, previewed and test-sent from the console. */
export const emailTemplateSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  audience: z.enum(["customer", "creator", "staff", "visitor"]),
  sentBy: z.enum(["mushin", "supabase"]),
  when: z.string(),
  subject: z.string(),
  supabase: z.object({ file: z.string(), subject: z.string() }).nullable(),
});
export const emailTemplateListSchema = z.object({ templates: z.array(emailTemplateSummarySchema) });
export const emailTemplatePreviewSchema = z.object({ id: z.string(), subject: z.string(), text: z.string(), html: z.string() });
export const emailTestResultSchema = z.object({ sent: z.literal(true), to: z.string() });
export type EmailTemplateSummary = z.infer<typeof emailTemplateSummarySchema>;

/** The email send log (0132, owner 8 Dec): staff read it on the Emails page. */
export const emailLogQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(["sent", "failed"]).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export const emailLogEntrySchema = z.object({
  id: z.number(),
  createdAt: z.string(),
  template: z.string(),
  recipient: z.string(),
  sender: z.string(),
  subject: z.string(),
  status: z.enum(["sent", "failed"]),
  provider: z.string(),
  providerMessageId: z.string().nullable(),
  error: z.string().nullable(),
});
export const emailLogSchema = z.object({ entries: z.array(emailLogEntrySchema) });
export type EmailLogEntry = z.infer<typeof emailLogEntrySchema>;
