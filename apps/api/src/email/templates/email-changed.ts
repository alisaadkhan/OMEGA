import { defineEmail } from "../define";
import { AUTH_SAMPLE, REQUIRED, type AuthEmailData } from "./_auth";

/** Security notice: email changed. Sent by Supabase Auth (paste into Supabase: Authentication → Emails; scripts/email-templates.ts writes the file). */
export const emailChangedEmail = defineEmail<AuthEmailData>({
  id: "auth_email_changed_notification",
  name: "Security notice: email changed",
  audience: "customer",
  sentBy: "supabase",
  supabase: { file: "email_changed_notification", subject: "Your MUSHIN email address was changed" },
  when: "After a customer's email changes; Supabase sends it.",
  sample: AUTH_SAMPLE,
  subject: () => "Your MUSHIN email address was changed",
  text: () => "",
  content: (d, appUrl) => ({
    preheader: "Your MUSHIN email address was changed.",
    badges: [{ text: "Security notice", tone: "warning" }],
    heading: "Your email address was changed",
    paragraphs: [`Your MUSHIN account email was changed from ${d.oldEmail} to ${d.email}.`],
    button: { label: "Review account security", url: `${appUrl}/#/dashboard/settings` },
    after: ["If you did not do this, reset your password straight away and contact MUSHIN support."],
    footer: REQUIRED,
  }),
});
