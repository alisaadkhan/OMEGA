import { defineEmail } from "../define";
import { AUTH_SAMPLE, REQUIRED, type AuthEmailData } from "./_auth";

/** Password reset. Sent by Supabase Auth (paste into Supabase: Authentication → Emails; scripts/email-templates.ts writes the file). */
export const passwordResetEmail = defineEmail<AuthEmailData>({
  id: "auth_recovery",
  name: "Password reset",
  audience: "customer",
  sentBy: "supabase",
  supabase: { file: "recovery", subject: "Reset your MUSHIN password" },
  when: "A customer asks to reset their password; Supabase sends it.",
  sample: AUTH_SAMPLE,
  subject: () => "Reset your MUSHIN password",
  text: () => "",
  content: (d) => ({
    preheader: "Choose a new password for MUSHIN.",
    heading: "Reset your MUSHIN password",
    paragraphs: ["We received a request to reset your password. The link works once."],
    button: { label: "Reset password", url: d.link },
    after: ["If you did not ask for this, ignore this email; your account stays safe and your password stays the same."],
    footer: REQUIRED,
  }),
});
