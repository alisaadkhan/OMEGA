import { notificationEmail } from "./_notification";

/** Credits running low. Sent when: The balance drops under the low-credit line. */
export const creditsLowEmail = notificationEmail({
  kind: "credits_low",
  name: "Credits running low",
  when: "The balance drops under the low-credit line.",
  look: { button: "Top up credits", badge: [{ text: "Running low", tone: "info" }] },
  sample: { title: "Your credits are running low", body: "You have 300 credits left.", link: "#/dashboard/billing" },
});
