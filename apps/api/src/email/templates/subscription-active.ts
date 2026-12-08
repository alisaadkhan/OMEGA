import { notificationEmail } from "./_notification";

/** Plan activated or renewed. Sent when: A plan payment goes through (new plan or renewal). */
export const subscriptionActiveEmail = notificationEmail({
  kind: "plan_purchased",
  name: "Plan activated or renewed",
  when: "A plan payment goes through (new plan or renewal).",
  look: { button: "Open your workspace" },
  sample: { title: "Your Growth plan is active", body: "Your monthly credits were added. Thank you for your payment.", link: "#/dashboard/billing" },
});
