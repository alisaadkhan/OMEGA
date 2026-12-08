import { notificationEmail } from "./_notification";

/** Plan added by MUSHIN. Sent when: Staff put the account on a plan. */
export const planAssignedEmail = notificationEmail({
  kind: "plan_assigned",
  name: "Plan added by MUSHIN",
  when: "Staff put the account on a plan.",
  look: { button: "Go to your dashboard" },
  sample: { title: "MUSHIN added the Growth plan to your account", body: "Your plan's credits are ready to use.", link: "#/dashboard" },
});
