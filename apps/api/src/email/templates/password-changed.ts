import { defineEmail } from "../define";
import { AUTH_SAMPLE, REQUIRED, type AuthEmailData } from "./_auth";

/** Security notice: password changed. Sent by Supabase Auth (paste into Supabase: Authentication → Emails; scripts/email-templates.ts writes the file). */
export const passwordChangedEmail = defineEmail<AuthEmailData>({
  id: "auth_password_changed_notification",
  name: "Security notice: password changed",
  audience: "customer",
  sentBy: "supabase",
  supabase: { file: "password_changed_notification", subject: "Your MUSHIN password was changed" },
  when: "After a customer's password changes; Supabase sends it.",
  sample: AUTH_SAMPLE,
  subject: () => "Your MUSHIN password was changed",
  text: () => "",
  content: (d, appUrl) => ({
    preheader: "Your MUSHIN password was changed.",
    badges: [{ text: "Security notice", tone: "warning" }],
    heading: "Your password was changed",
    paragraphs: [`The password of your MUSHIN account (${d.email}) was just changed.`],
    button: { label: "Review account security", url: `${appUrl}/#/dashboard/settings` },
    after: ["If you did not do this, reset your password straight away and contact MUSHIN support."],
    footer: REQUIRED,
  }),
});
