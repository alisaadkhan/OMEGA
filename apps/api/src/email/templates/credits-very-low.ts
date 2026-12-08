import { notificationEmail } from "./_notification";

/** Credits almost used up. Sent when: The balance drops under the very-low line. */
export const creditsVeryLowEmail = notificationEmail({
  kind: "credits_very_low",
  name: "Credits almost used up",
  when: "The balance drops under the very-low line.",
  look: { button: "Add more credits", badge: [{ text: "Almost used up", tone: "danger" }] },
  sample: { title: "Your credits are almost used up", body: "You have 50 credits left.", link: "#/dashboard/billing" },
});
