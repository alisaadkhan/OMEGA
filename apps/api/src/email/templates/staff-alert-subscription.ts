import { staffAlertEmail } from "./_staff-alert";

/** Staff alert: New subscription. Sent when: A customer starts or changes a plan. */
export const staffAlertSubscriptionEmail = staffAlertEmail({
  kind: "subscription",
  name: "New subscription",
  when: "A customer starts or changes a plan.",
  look: { button: "View the account" },
  sample: { title: "Lahore Bakes started the Growth plan", body: "Monthly, $30.", link: "#subscriptions" },
});
