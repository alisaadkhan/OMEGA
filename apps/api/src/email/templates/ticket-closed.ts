import { notificationEmail } from "./_notification";

/** Ticket closed. Sent when: Support closes a ticket. */
export const ticketClosedEmail = notificationEmail({
  kind: "ticket_closed",
  name: "Ticket closed",
  when: "Support closes a ticket.",
  look: { button: "View the conversation" },
  sample: { title: "Your ticket was closed", body: "Wrong follower count", link: "#/dashboard/support" },
});
