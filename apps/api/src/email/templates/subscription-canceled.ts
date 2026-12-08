import { notificationEmail } from "./_notification";

/** Subscription canceled. Sent when: The plan is canceled (by the customer or at period end). */
export const subscriptionCanceledEmail = notificationEmail({
  kind: "subscription_canceled",
  name: "Subscription canceled",
  when: "The plan is canceled (by the customer or at period end).",
  look: { button: "Manage billing" },
  sample: { title: "Your subscription was canceled", body: "You keep access until the end of the period you paid for.", link: "#/dashboard/billing" },
});
