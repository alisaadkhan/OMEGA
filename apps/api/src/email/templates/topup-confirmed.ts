import { notificationEmail } from "./_notification";

/** Credit top-up confirmed. Sent when: A one-time credit pack payment goes through. */
export const topupConfirmedEmail = notificationEmail({
  kind: "topup_paid",
  name: "Credit top-up confirmed",
  when: "A one-time credit pack payment goes through.",
  look: { button: "Start searching", tone: "accent" },
  sample: { title: "Your credit top-up was added", body: "2,000 credits were added to your account.", link: "#/dashboard/billing" },
});
