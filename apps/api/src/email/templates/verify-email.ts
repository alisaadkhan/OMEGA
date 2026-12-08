import { defineEmail } from "../define";
import { AUTH_SAMPLE, REQUIRED, type AuthEmailData } from "./_auth";

/** Verify email (sign-up confirmation). Sent by Supabase Auth (paste into Supabase: Authentication → Emails; scripts/email-templates.ts writes the file). */
export const verifyEmailEmail = defineEmail<AuthEmailData>({
  id: "auth_confirmation",
  name: "Verify email (sign-up confirmation)",
  audience: "customer",
  sentBy: "supabase",
  supabase: { file: "confirmation", subject: "Confirm your MUSHIN email" },
  when: "Someone signs up; Supabase sends it.",
  sample: AUTH_SAMPLE,
  subject: () => "Confirm your MUSHIN email",
  text: () => "",
  content: (d) => ({
    preheader: "Confirm your email to start using MUSHIN.",
    heading: "Confirm your email address",
    paragraphs: ["Welcome to MUSHIN. Confirm your email address so we can open your account."],
    button: { label: "Confirm email", url: d.link },
    after: ["If you did not sign up for MUSHIN, ignore this email."],
    footer: REQUIRED,
  }),
});
