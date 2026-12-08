import type { EmailBadge } from "@mushin/integrations";
import { defineEmail } from "../define";

/** Staff console alerts (0106): the database writes the title and text; these files decide how each kind looks. */
export type StaffAlertData = { name: string | null; title: string; body: string; link: string | null };
export type StaffAlertLook = { button: string; badge?: EmailBadge; quote?: string };

export function staffAlertEmail(o: { kind: string; name: string; when: string; look: StaffAlertLook; sample: Omit<StaffAlertData, "name"> }) {
  // Stored links are "#checks?…" (the bell's counts use that form); emails get the clean address /_omega_/checks?… (8 Dec).
  const open = (d: StaffAlertData, appUrl: string) => `${appUrl}/_omega_/${(d.link ?? "").replace(/^#?\/*/, "")}`;
  return defineEmail<StaffAlertData>({
    id: `staff_${o.kind}`,
    name: `Staff alert: ${o.name}`,
    audience: "staff",
    when: o.when,
    sample: { name: "Sana", ...o.sample },
    subject: (d) => `[MUSHIN staff] ${d.title}`,
    text: (d, appUrl) =>
      [`Hello${d.name ? ` ${d.name}` : ""},`, "", d.title, ...(d.body ? ["", d.body] : []), "", `${o.look.button}: ${open(d, appUrl)}`, "", "Turn these emails off in the console under Settings."].join("\n"),
    content: (d, appUrl) => ({
      preheader: d.body || d.title,
      badges: [{ text: "Staff alert" }, ...(o.look.badge ? [o.look.badge] : [])],
      heading: d.title,
      ...(d.body ? (o.look.quote ? { quote: { label: o.look.quote, text: d.body } } : { note: d.body }) : {}),
      button: { label: o.look.button, url: open(d, appUrl) },
      footer: { settingsUrl: `${appUrl}/_omega_/settings` },
    }),
  });
}
