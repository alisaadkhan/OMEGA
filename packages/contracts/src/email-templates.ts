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
