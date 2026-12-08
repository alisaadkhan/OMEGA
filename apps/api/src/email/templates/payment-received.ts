import { notificationEmail } from "./_notification";

/** Payment received. Sent when: A payment is recorded that is not a plan or top-up. */
export const paymentReceivedEmail = notificationEmail({
  kind: "payment_received",
  name: "Payment received",
  when: "A payment is recorded that is not a plan or top-up.",
  look: { button: "Open Credits & Billing" },
  sample: { title: "We received your payment", body: "Thank you. Your receipt is in Credits & Billing.", link: "#/dashboard/billing" },
});
