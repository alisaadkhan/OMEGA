import { notificationEmail } from "./_notification";

/** Ticket resolved. Sent when: Support marks a ticket resolved. */
export const ticketResolvedEmail = notificationEmail({
  kind: "ticket_resolved",
  name: "Ticket resolved",
  when: "Support marks a ticket resolved.",
  look: { button: "View the conversation" },
  sample: { title: "Your ticket was resolved", body: "Wrong follower count", link: "#/dashboard/support" },
});
