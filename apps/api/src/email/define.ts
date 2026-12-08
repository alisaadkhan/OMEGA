import { renderEmailHtml, type EmailContent } from "@mushin/integrations";

/**
 * One file per email type (owner, 8 Dec): every email MUSHIN sends, or that Supabase sends for it, is defined once in
 * `templates/`, with sample data so staff can preview and test-send each one. All share the one design in
 * `renderEmailHtml` (packages/integrations/src/email/html.ts).
 */
export type EmailAudience = "customer" | "creator" | "staff" | "visitor";
/** "supabase": Supabase Auth sends it (the HTML is pasted into the dashboard; see scripts/email-templates.ts). */
export type EmailSender = "mushin" | "supabase";
export type RenderedEmail = { subject: string; text: string; html: string };

export type EmailTemplate<D = unknown> = {
  id: string;
  /** What staff see in the preview list. */
  name: string;
  audience: EmailAudience;
  sentBy: EmailSender;
  /** When it is sent, in one plain sentence. */
  when: string;
  sample: D;
  /** Supabase-sent emails: the dashboard template it becomes, and the subject to set there. */
  supabase?: { file: string; subject: string };
  render: (data: D, appUrl: string) => RenderedEmail;
};

export function defineEmail<D>(t: {
  id: string;
  name: string;
  audience: EmailAudience;
  sentBy?: EmailSender;
  supabase?: { file: string; subject: string };
  when: string;
  sample: D;
  subject: (data: D) => string;
  text: (data: D, appUrl: string) => string;
  content: (data: D, appUrl: string) => Omit<EmailContent, "appUrl">;
}): EmailTemplate<D> {
  return {
    id: t.id,
    name: t.name,
    audience: t.audience,
    sentBy: t.sentBy ?? "mushin",
    when: t.when,
    sample: t.sample,
    ...(t.supabase ? { supabase: t.supabase } : {}),
    render: (data, appUrl) => ({ subject: t.subject(data), text: t.text(data, appUrl), html: renderEmailHtml({ appUrl, ...t.content(data, appUrl) }) }),
  };
}
