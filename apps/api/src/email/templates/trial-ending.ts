import { notificationEmail } from "./_notification";

/** Free trial ending soon. Sent when: Two days before the free trial ends. */
export const trialEndingEmail = notificationEmail({
  kind: "trial_ending",
  name: "Free trial ending soon",
  when: "Two days before the free trial ends.",
  look: { button: "Choose a plan" },
  sample: { title: "Your free trial ends soon", body: "Choose a plan to keep searching after it ends.", link: "#/dashboard/billing" },
});
