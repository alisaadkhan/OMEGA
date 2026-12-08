import { staffAlertEmail } from "./_staff-alert";

/** Staff alert: New support ticket or message. Sent when: A customer opens a ticket or writes in one. */
export const staffAlertTicketEmail = staffAlertEmail({
  kind: "ticket",
  name: "New support ticket or message",
  when: "A customer opens a ticket or writes in one.",
  look: { button: "Reply in Support", quote: "Customer message" },
  sample: { title: "New ticket: Wrong follower count", body: "The follower count on this creator looks old.", link: "#tickets" },
});
