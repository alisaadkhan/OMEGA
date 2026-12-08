import { notificationEmail } from "./_notification";

/** A creator replied. Sent when: A creator answers a brand's Approach message. */
export const approachReplyEmail = notificationEmail({
  kind: "approach_reply",
  name: "A creator replied",
  when: "A creator answers a brand's Approach message.",
  look: { button: "Read the reply", tone: "accent", quote: "About your message" },
  sample: { title: "A creator replied to you", body: "Hi! Thanks for reaching out, I'd love to hear more about the campaign.", link: "#/dashboard/approach" },
});
