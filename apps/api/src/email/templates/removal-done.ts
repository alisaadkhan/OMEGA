import { defineEmail } from "../define";

/** Confirmation to the person who asked for their creator profile to be removed (sent once staff approve it). */
export const removalDoneEmail = defineEmail<Record<string, never>>({
  id: "removal_done",
  name: "Creator data removal processed",
  audience: "creator",
  when: "Staff approve a creator's request to remove their profile.",
  sample: {},
  subject: () => "Your data removal request was processed",
  text: () =>
    ["Hello,", "", "Your data removal request was processed: your public creator profile was removed from MUSHIN's catalogue.", "It will no longer appear in brand searches, shortlists or exports.", "", "If you have questions, reply to this email.", "", "MUSHIN"].join("\n"),
  content: (_d, appUrl) => ({
    badges: [{ text: "Data removal", tone: "info" }],
    heading: "Your data removal request was processed",
    paragraphs: ["Your public creator profile was removed from MUSHIN's discovery catalogue.", "It will no longer appear in brand searches, shortlists or exports."],
    button: { label: "Visit MUSHIN", url: appUrl },
    after: ["Questions? Reply to this email."],
    footer: { lines: ["You get this email because you asked MUSHIN to remove your profile."] },
  }),
});
