import { staffAlertEmail } from "./_staff-alert";

/** Staff alert: Other staff alert. Sent when: Any other staff console alert. */
export const staffAlertDefaultEmail = staffAlertEmail({
  kind: "default",
  name: "Other staff alert",
  when: "Any other staff console alert.",
  look: { button: "Open the staff console" },
  sample: { title: "Something needs a look", body: "Open the console for details.", link: null },
});
