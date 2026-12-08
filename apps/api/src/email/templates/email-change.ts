import { defineEmail } from "../define";
import { AUTH_SAMPLE, REQUIRED, type AuthEmailData } from "./_auth";

/** Confirm new email address. Sent by Supabase Auth (paste into Supabase: Authentication → Emails; scripts/email-templates.ts writes the file). */
export const emailChangeEmail = defineEmail<AuthEmailData>({
  id: "auth_email_change",
  name: "Confirm new email address",
  audience: "customer",
  sentBy: "supabase",
  supabase: { file: "email_change", subject: "Confirm your new MUSHIN email" },
  when: "A customer changes their email; Supabase sends it.",
  sample: AUTH_SAMPLE,
  subject: () => "Confirm your new MUSHIN email",
  text: () => "",
  content: (d) => ({
    preheader: "Confirm your new email address.",
    heading: "Confirm your new email address",
    paragraphs: [`You asked to change your MUSHIN email from ${d.email} to ${d.newEmail}. Confirm it with the button below.`],
    button: { label: "Confirm new email", url: d.link },
    after: ["If you did not ask for this, ignore this email and change your password."],
    footer: REQUIRED,
  }),
});
