import { defineEmail } from "../define";
import { AUTH_SAMPLE, REQUIRED, type AuthEmailData } from "./_auth";

/** Verification code. Sent by Supabase Auth (paste into Supabase: Authentication → Emails; scripts/email-templates.ts writes the file). */
export const reauthenticationEmail = defineEmail<AuthEmailData>({
  id: "auth_reauthentication",
  name: "Verification code",
  audience: "customer",
  sentBy: "supabase",
  supabase: { file: "reauthentication", subject: "Your MUSHIN verification code" },
  when: "A signed-in customer confirms a sensitive change; Supabase sends it.",
  sample: AUTH_SAMPLE,
  subject: () => "Your MUSHIN verification code",
  text: () => "",
  content: (d) => ({
    preheader: "Your MUSHIN verification code.",
    heading: "Your verification code",
    paragraphs: ["Enter this 6-digit code in MUSHIN to confirm it is you. It expires in 1 hour."],
    code: d.token,
    after: ["If you did not ask for this, change your password."],
    footer: REQUIRED,
  }),
});
