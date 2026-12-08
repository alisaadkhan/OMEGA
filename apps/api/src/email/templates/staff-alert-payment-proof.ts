import { staffAlertEmail } from "./_staff-alert";

/** Staff alert: Bank transfer receipt to review (owner, 8 Dec). Sent when: A customer sends a bank transfer receipt. */
export const staffAlertPaymentProofEmail = staffAlertEmail({
  kind: "payment_proof",
  name: "Bank transfer receipt to review",
  when: "A customer sends a photo of a bank transfer receipt.",
  look: { button: "Review the receipt", badge: { text: "Receipt", tone: "info" } },
  sample: { title: "Bank transfer receipt to review", body: "Lahore Bakes (ayesha@lahorebakes.pk) sent Rs 9,999 for the Growth plan.", link: "#subscriptions" },
});
