import { staffAlertEmail } from "./_staff-alert";

/** Staff alert: New customer signed up. Sent when: A new customer account is created. */
export const staffAlertNewUserEmail = staffAlertEmail({
  kind: "new_user",
  name: "New customer signed up",
  when: "A new customer account is created.",
  look: { button: "Open in Users" },
  sample: { title: "New customer: Lahore Bakes", body: "ayesha@lahorebakes.pk signed up.", link: "#users" },
});
