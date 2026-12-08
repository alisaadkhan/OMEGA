import { notificationEmail } from "./_notification";

/** Welcome: free trial started. Sent when: Staff approve a free trial; the account's trial credits are ready. */
export const welcomeEmail = notificationEmail({
  kind: "trial_started",
  name: "Welcome: free trial started",
  when: "Staff approve a free trial; the account's trial credits are ready.",
  look: { button: "Start discovering creators", tone: "accent" },
  sample: { title: "Your free trial has started", body: "Your 14-day free trial is on, with 1,000 credits to search and discover creators.", link: "#/dashboard/search" },
});
