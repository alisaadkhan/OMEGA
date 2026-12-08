import { notificationEmail } from "./_notification";

/** Free trial ended. Sent when: The free trial has ended. */
export const trialExpiredEmail = notificationEmail({
  kind: "trial_expired",
  name: "Free trial ended",
  when: "The free trial has ended.",
  look: { button: "Choose a plan" },
  sample: { title: "Your free trial has ended", body: "Your lists and campaigns are kept. Choose a plan to search again.", link: "#/dashboard/billing" },
});
