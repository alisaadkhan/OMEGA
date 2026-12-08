import { notificationEmail } from "./_notification";

/** Payment failed. Sent when: A plan payment fails (the plan is past due). */
export const paymentFailedEmail = notificationEmail({
  kind: "payment_failed",
  name: "Payment failed",
  when: "A plan payment fails (the plan is past due).",
  look: { button: "Update payment method", badge: [{ text: "Action required", tone: "danger" }] },
  sample: { title: "Your payment did not go through", body: "Update your payment method in Credits & Billing to keep your plan.", link: "#/dashboard/billing" },
});
