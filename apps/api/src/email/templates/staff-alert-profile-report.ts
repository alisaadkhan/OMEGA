import { staffAlertEmail } from "./_staff-alert";

/** Staff alert: Creator profile reported. Sent when: A customer reports a creator profile. */
export const staffAlertProfileReportEmail = staffAlertEmail({
  kind: "profile_report",
  name: "Creator profile reported",
  when: "A customer reports a creator profile.",
  look: { button: "Review in Creator Checks", badge: { text: "Reported profile", tone: "danger" } },
  sample: { title: "A creator profile was reported", body: "Reason: not based in Pakistan.", link: "#creators" },
});
