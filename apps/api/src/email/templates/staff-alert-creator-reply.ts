import { staffAlertEmail } from "./_staff-alert";

/** Staff alert: Creator reply. Sent once to the designated CEO when a creator replies to a rate email. */
export const staffAlertCreatorReplyEmail = staffAlertEmail({
  kind: "creator_reply",
  name: "Creator reply",
  when: "A creator replies to a rate question or catalogue update email.",
  look: { button: "Open creator inbox" },
  sample: { title: "Creator replied", body: "A creator replied to a rate or catalogue email.", link: "#inbox" },
});
