import { notificationEmail } from "./_notification";

/** Live search did not finish. Sent when: A live search fails; nothing is charged. */
export const liveSearchFailedEmail = notificationEmail({
  kind: "live_search_failed",
  name: "Live search did not finish",
  when: "A live search fails; nothing is charged.",
  look: { button: "Open Search" },
  sample: { title: "Your live search did not finish", body: "Nothing was charged. Try again in a few minutes.", link: "#/dashboard/search" },
});
