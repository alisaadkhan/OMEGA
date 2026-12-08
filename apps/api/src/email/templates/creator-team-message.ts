import { defineEmail } from "../define";

export type CreatorTeamMessageData = { subject: string; message: string; unsubscribeUrl: string };

/** The MUSHIN team writing to a creator from the staff console (Creator Checks). Replies come to the MUSHIN mailbox. */
export const creatorTeamMessageEmail = defineEmail<CreatorTeamMessageData>({
  id: "creator_team_message",
  name: "MUSHIN team message to a creator",
  audience: "creator",
  when: "Staff email a creator from Creator Checks (for example to confirm their details).",
  sample: { subject: "Is this still your business email?", message: "Hello, we want to make sure brands reach you at the right address. Is this email still the best one for collaborations?", unsubscribeUrl: "https://mushin.site/#/unsubscribe/sample" },
  subject: (d) => d.subject.trim().slice(0, 200),
  text: (d) => [d.message.trim(), "", "—", "Sent by the MUSHIN team.", `To stop receiving emails sent through MUSHIN: ${d.unsubscribeUrl}`].join("\n"),
  content: (d) => ({
    preheader: d.message.trim().slice(0, 120),
    badges: [{ text: "From the MUSHIN team", tone: "info" }],
    heading: d.subject.trim().slice(0, 200),
    paragraphs: [d.message.trim()],
    note: "Reply to this email to answer the MUSHIN team.",
    footer: { lines: ["Sent by the MUSHIN team."], unsubscribe: { label: "Stop receiving emails sent through MUSHIN", url: d.unsubscribeUrl } },
  }),
});
