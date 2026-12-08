import { staffAlertEmail } from "./_staff-alert";

/** Staff alert: Creator auto-hidden. Sent when: A creator is hidden automatically and needs a look. */
export const staffAlertCreatorReviewEmail = staffAlertEmail({
  kind: "creator_review",
  name: "Creator auto-hidden",
  when: "A creator is hidden automatically and needs a look.",
  look: { button: "Inspect the creator", badge: { text: "Auto-hidden · needs review", tone: "danger" } },
  sample: { title: "A creator was hidden and needs review", body: "Three customers reported a wrong contact.", link: "#creators" },
});
