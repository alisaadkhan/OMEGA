import { staffAlertEmail } from "./_staff-alert";

/** Staff alert: Customer payment failed. Sent when: A customer's plan payment fails. */
export const staffAlertPaymentFailedEmail = staffAlertEmail({
  kind: "payment_failed",
  name: "Customer payment failed",
  when: "A customer's plan payment fails.",
  look: { button: "Open the subscriptions", badge: { text: "Payment failed", tone: "danger" } },
  sample: { title: "A customer's payment failed", body: "Lahore Bakes, Growth plan.", link: "#subscriptions" },
});
