import { notificationEmail } from "./_notification";

/** Other account notice. Sent when: Any other account notice (button: Open MUSHIN). */
export const accountNotificationEmail = notificationEmail({
  kind: "default",
  name: "Other account notice",
  when: "Any other account notice (button: Open MUSHIN).",
  look: { button: "Open MUSHIN" },
  sample: { title: "Your account was updated", body: "A change was made to your MUSHIN account.", link: "#/dashboard" },
});
