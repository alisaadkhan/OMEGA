/**
 * Writes the Supabase Auth email templates (sign-up confirmation, password reset, email change, sign-in code, notices)
 * in MUSHIN's email design (owner, 6 Dec). Supabase sends these itself, so they are Go templates: {{ .ConfirmationURL }},
 * {{ .Token }}, {{ .Email }}, {{ .NewEmail }}, {{ .OldEmail }}, {{ .SiteURL }}. Run: npx tsx scripts/email-templates.ts
 * For the hosted projects, paste each file into Supabase → Authentication → Emails (the subject is listed in the README).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderEmailHtml, type EmailContent } from "../packages/integrations/src/email/html";

const SITE = "https://site.placeholder";
const LINK = "https://link.placeholder";
const out = join(import.meta.dirname, "..", "supabase", "templates");
mkdirSync(out, { recursive: true });

const required = { lines: ["You get this email because of your MUSHIN account. It cannot be turned off."] };
const write = (name: string, c: Omit<EmailContent, "appUrl">) => {
  const html = renderEmailHtml({ appUrl: SITE, ...c })
    .replaceAll(LINK, "{{ .ConfirmationURL }}")
    .replaceAll(SITE, "{{ .SiteURL }}")
    .replaceAll("__TOKEN__", "{{ .Token }}")
    .replaceAll("__EMAIL__", "{{ .Email }}")
    .replaceAll("__NEW_EMAIL__", "{{ .NewEmail }}")
    .replaceAll("__OLD_EMAIL__", "{{ .OldEmail }}");
  writeFileSync(join(out, `${name}.html`), html);
};

write("confirmation", {
  preheader: "Confirm your email to start using MUSHIN.",
  heading: "Confirm your email address",
  paragraphs: ["Welcome to MUSHIN. Confirm your email address so we can open your account."],
  button: { label: "Confirm email", url: LINK },
  after: ["If you did not sign up for MUSHIN, ignore this email."],
  footer: required,
});
write("recovery", {
  preheader: "Choose a new password for MUSHIN.",
  heading: "Reset your MUSHIN password",
  paragraphs: ["We received a request to reset your password. The link works once."],
  button: { label: "Reset password", url: LINK },
  after: ["If you did not ask for this, ignore this email; your account stays safe and your password stays the same."],
  footer: required,
});
write("magic_link", {
  preheader: "Your MUSHIN sign-in link.",
  heading: "Your sign-in link",
  paragraphs: ["Open this link to sign in to MUSHIN. It works once."],
  button: { label: "Sign in to MUSHIN", url: LINK },
  after: ["If you did not ask for this, ignore this email."],
  footer: required,
});
write("reauthentication", {
  preheader: "Your MUSHIN verification code.",
  heading: "Your verification code",
  paragraphs: ["Enter this 6-digit code in MUSHIN to confirm it is you. It expires in 1 hour."],
  code: "__TOKEN__",
  after: ["If you did not ask for this, change your password."],
  footer: required,
});
write("email_change", {
  preheader: "Confirm your new email address.",
  heading: "Confirm your new email address",
  paragraphs: ["You asked to change your MUSHIN email from __EMAIL__ to __NEW_EMAIL__. Confirm it with the button below."],
  button: { label: "Confirm new email", url: LINK },
  after: ["If you did not ask for this, ignore this email and change your password."],
  footer: required,
});
write("email_changed_notification", {
  preheader: "Your MUSHIN email address was changed.",
  badges: [{ text: "Security notice", tone: "warning" }],
  heading: "Your email address was changed",
  paragraphs: ["Your MUSHIN account email was changed from __OLD_EMAIL__ to __EMAIL__."],
  button: { label: "Review account security", url: `${SITE}/#/dashboard/settings` },
  after: ["If you did not do this, reset your password straight away and contact MUSHIN support."],
  footer: required,
});
write("password_changed_notification", {
  preheader: "Your MUSHIN password was changed.",
  badges: [{ text: "Security notice", tone: "warning" }],
  heading: "Your password was changed",
  paragraphs: ["The password of your MUSHIN account (__EMAIL__) was just changed."],
  button: { label: "Review account security", url: `${SITE}/#/dashboard/settings` },
  after: ["If you did not do this, reset your password straight away and contact MUSHIN support."],
  footer: required,
});
console.log(`Wrote templates to ${out}`);
