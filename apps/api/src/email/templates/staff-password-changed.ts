import { defineEmail } from "../define";

export type StaffPasswordChangedData = { name: string; by: string };

/** Sent to the person whose password an Admin or the CEO reset. Never contains the new password. */
export const staffPasswordChangedEmail = defineEmail<StaffPasswordChangedData>({
  id: "staff_password_changed",
  name: "Staff: password changed by an admin",
  audience: "staff",
  when: "An Admin or the CEO resets a staff member's password in Staff Team.",
  sample: { name: "Sana", by: "Ali (CEO)" },
  subject: () => "[MUSHIN staff] Your password was changed by an admin",
  text: (d, appUrl) =>
    [`Hello ${d.name},`, "", `${d.by} reset the password of your MUSHIN staff account, and every device was signed out.`, "Sign in with the temporary password they give you, then choose your own in Settings.", "If you did not expect this, tell the CEO straight away.", "", `Sign in: ${appUrl}/_omega_`].join("\n"),
  content: (d, appUrl) => ({
    badges: [{ text: "Staff account" }],
    heading: "Your staff password was changed by an admin",
    paragraphs: [`Hello ${d.name}, ${d.by} reset the password of your MUSHIN staff account, and every device was signed out.`],
    note: "Sign in with the temporary password they give you, then choose your own in Settings. This email never contains a password.",
    button: { label: "Sign in to the console", url: `${appUrl}/_omega_` },
    after: ["If you did not expect this, tell the CEO straight away."],
    footer: { lines: ["MUSHIN staff console"] },
  }),
});
