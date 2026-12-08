import { notificationEmail } from "./_notification";

/** Credits added by MUSHIN. Sent when: Staff add credits to the account. */
export const creditsAddedEmail = notificationEmail({
  kind: "credits_added",
  name: "Credits added by MUSHIN",
  when: "Staff add credits to the account.",
  look: { button: "Start searching", tone: "accent" },
  sample: { title: "MUSHIN added credits to your account", body: "500 credits were added.", link: "#/dashboard/billing" },
});
