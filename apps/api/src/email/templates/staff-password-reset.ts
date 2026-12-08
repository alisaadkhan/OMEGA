import { defineEmail } from "../define";

export type StaffPasswordResetData = { name: string; link: string | null };

/**
 * Staff "Forgot password" (owner, 6 Dec). With two-factor on, a one-time link (30 minutes); without it, an email saying
 * an Admin must reset it. Required security email: no "turn off" link.
 */
export const staffPasswordResetEmail = defineEmail<StaffPasswordResetData>({
  id: "staff_password_reset",
  name: "Staff: reset your password",
  audience: "staff",
  when: "A staff member uses Forgot password on the console sign-in page.",
  sample: { name: "Sana", link: "https://mushin.site/_omega_/reset#token=sample" },
  subject: () => "[MUSHIN staff] Reset your password",
  text: (d) =>
    (d.link
      ? [`Hello ${d.name},`, "", "Someone asked to reset the password of your MUSHIN staff account. To choose a new password, open this link within 30 minutes:", "", d.link, "", "You will also need the code from your authenticator app.", "If you did not ask for this, ignore this email; your password stays the same."]
      : [`Hello ${d.name},`, "", "Someone asked to reset the password of your MUSHIN staff account. Two-factor sign-in is off for your account, so it cannot be reset by email.", "Ask an Admin or the CEO to reset it for you under Staff Team, then turn on two-factor sign-in in Settings.", "If you did not ask for this, ignore this email; your password stays the same."]
    ).join("\n"),
  content: (d) =>
    d.link
      ? {
          preheader: "The link works once, for 30 minutes.",
          badges: [{ text: "Staff account" }],
          heading: "Reset your staff console password",
          paragraphs: [`Hello ${d.name}, someone asked to reset the password of your MUSHIN staff account. The link below works once, for 30 minutes.`],
          note: "You will also need the 6-digit code from your authenticator app.",
          button: { label: "Choose a new password", url: d.link },
          after: ["If you did not ask for this, ignore this email; your password stays the same. If it keeps happening, tell the CEO."],
          footer: { lines: ["MUSHIN staff console"] },
        }
      : {
          badges: [{ text: "Staff account" }],
          heading: "Your password cannot be reset by email",
          paragraphs: [
            `Hello ${d.name}, someone asked to reset the password of your MUSHIN staff account. Two-factor sign-in is off for your account, so it cannot be reset by email.`,
            "Ask an Admin or the CEO to reset it for you under Staff Team, then turn on two-factor sign-in in Settings.",
          ],
          after: ["If you did not ask for this, ignore this email; your password stays the same."],
          footer: { lines: ["MUSHIN staff console"] },
        },
});
