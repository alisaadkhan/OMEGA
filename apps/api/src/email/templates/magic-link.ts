import { defineEmail } from "../define";
import { AUTH_SAMPLE, REQUIRED, type AuthEmailData } from "./_auth";

/** Sign-in link. Sent by Supabase Auth (paste into Supabase: Authentication → Emails; scripts/email-templates.ts writes the file). */
export const magicLinkEmail = defineEmail<AuthEmailData>({
  id: "auth_magic_link",
  name: "Sign-in link",
  audience: "customer",
  sentBy: "supabase",
  supabase: { file: "magic_link", subject: "Your MUSHIN sign-in link" },
  when: "A customer asks for a sign-in link; Supabase sends it.",
  sample: AUTH_SAMPLE,
  subject: () => "Your MUSHIN sign-in link",
  text: () => "",
  content: (d) => ({
    preheader: "Your MUSHIN sign-in link.",
    heading: "Your sign-in link",
    paragraphs: ["Open this link to sign in to MUSHIN. It works once."],
    button: { label: "Sign in to MUSHIN", url: d.link },
    after: ["If you did not ask for this, ignore this email."],
    footer: REQUIRED,
  }),
});
