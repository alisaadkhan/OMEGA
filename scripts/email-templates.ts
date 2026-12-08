/**
 * Writes the Supabase Auth email templates from the one-file-per-email definitions in apps/api/src/email/templates/
 * (the ones with `sentBy: "supabase"`). Supabase sends these itself, so the sample values become Go template variables:
 * {{ .ConfirmationURL }}, {{ .Token }}, {{ .Email }}, {{ .NewEmail }}, {{ .OldEmail }}, {{ .SiteURL }}.
 * Run: npx tsx scripts/email-templates.ts. Paste each file into Supabase → Authentication → Emails (subject in
 * supabase/config.toml and in docs/email-templates/).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EMAIL_TEMPLATES } from "../apps/api/src/email/registry";
import type { AuthEmailData } from "../apps/api/src/email/templates/_auth";

const SITE = "https://site.placeholder";
const vars: AuthEmailData = { link: "https://link.placeholder", token: "__TOKEN__", email: "__EMAIL__", newEmail: "__NEW_EMAIL__", oldEmail: "__OLD_EMAIL__" };
const out = join(import.meta.dirname, "..", "supabase", "templates");
mkdirSync(out, { recursive: true });

// Links stay on MUSHIN's own address (owner, 8 Dec): #/auth/confirm checks the token itself (frontend lib/supabase.ts
// confirmTokenLink), from any browser. Set the Site URL in Supabase to the site's address (https://www.mushiniq.com).
const TOKEN_TYPE: Record<string, string> = { confirmation: "email", magic_link: "email", recovery: "recovery", email_change: "email_change", invite: "invite" };
const linkFor = (file: string) => {
  const type = TOKEN_TYPE[file];
  return type ? `{{ .SiteURL }}/#/auth/confirm?token_hash={{ .TokenHash }}&type=${type}` : "{{ .ConfirmationURL }}";
};

for (const t of EMAIL_TEMPLATES) {
  if (t.sentBy !== "supabase" || !t.supabase) continue;
  const html = (t.render as unknown as (d: AuthEmailData, appUrl: string) => { html: string })(vars, SITE)
    .html.replaceAll(vars.link, linkFor(t.supabase.file))
    .replaceAll(SITE, "{{ .SiteURL }}")
    .replaceAll(vars.token, "{{ .Token }}")
    .replaceAll(vars.newEmail, "{{ .NewEmail }}")
    .replaceAll(vars.oldEmail, "{{ .OldEmail }}")
    .replaceAll(vars.email, "{{ .Email }}");
  writeFileSync(join(out, `${t.supabase.file}.html`), html);
}
console.log(`Wrote templates to ${out}`);
