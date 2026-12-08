import { notificationEmail } from "./_notification";

/** Support replied. Sent when: MUSHIN Support answers a ticket. */
export const ticketReplyEmail = notificationEmail({
  kind: "ticket_reply",
  name: "Support replied",
  when: "MUSHIN Support answers a ticket.",
  look: { button: "Reply in MUSHIN", tone: "accent", quote: "MUSHIN Support" },
  sample: { title: "Support replied: Wrong follower count", body: "Thanks for flagging this. We refreshed the profile and the count is correct now.", link: "#/dashboard/support" },
});
