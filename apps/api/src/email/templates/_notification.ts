import type { EmailContent } from "@mushin/integrations";
import { defineEmail } from "../define";

/**
 * Customer notifications (0100): the database writes the title and text when the event happens (a payment, a reply, a
 * finished live search); these files decide how each kind looks in the inbox. The bell shows the same title and text.
 */
export type NotificationEmailData = { name: string | null; title: string; body: string; link: string | null };
export type NotificationLook = { button: string; tone?: "accent"; badge?: EmailContent["badges"]; quote?: string };

export function notificationEmail(o: { kind: string; name: string; when: string; look: NotificationLook; sample: Omit<NotificationEmailData, "name"> }) {
  // Stored links keep their "#/dashboard/…" form (the bell's unread counts use it); emails get the clean address (8 Dec).
  const open = (d: NotificationEmailData, appUrl: string) => `${appUrl}/${(d.link ?? "#/dashboard").replace(/^#?\/*/, "")}`;
  const settings = (appUrl: string) => `${appUrl}/dashboard/settings`;
  return defineEmail<NotificationEmailData>({
    id: o.kind,
    name: o.name,
    audience: "customer",
    when: o.when,
    sample: { name: "Ayesha", ...o.sample },
    subject: (d) => d.title,
    text: (d, appUrl) =>
      [`Hello${d.name ? ` ${d.name}` : ""},`, "", d.title, ...(d.body ? ["", d.body] : []), "", `${o.look.button}: ${open(d, appUrl)}`, "", "MUSHIN", `Email settings: ${settings(appUrl)}`].join("\n"),
    content: (d, appUrl) => ({
      preheader: d.body || d.title,
      ...(o.look.badge ? { badges: o.look.badge } : {}),
      heading: d.title,
      ...(d.body ? (o.look.quote ? { quote: { label: o.look.quote, text: d.body } } : { paragraphs: [d.body] }) : {}),
      button: { label: o.look.button, url: open(d, appUrl), ...(o.look.tone ? { tone: o.look.tone } : {}) },
      footer: { settingsUrl: settings(appUrl) },
    }),
  });
}
