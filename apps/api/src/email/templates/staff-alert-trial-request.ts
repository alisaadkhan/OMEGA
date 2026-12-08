import { staffAlertEmail } from "./_staff-alert";

/** Staff alert: New free-trial request. Sent when: A customer sends the free-trial form. */
export const staffAlertTrialRequestEmail = staffAlertEmail({
  kind: "trial_request",
  name: "New free-trial request",
  when: "A customer sends the free-trial form.",
  look: { button: "Review the trial request" },
  sample: { title: "New free-trial request", body: "ayesha@lahorebakes.pk asked for a free trial.", link: "#trials" },
});
