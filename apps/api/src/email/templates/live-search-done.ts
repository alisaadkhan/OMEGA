import { notificationEmail } from "./_notification";

/** Live search finished. Sent when: A live search (Find new) finishes with results. */
export const liveSearchDoneEmail = notificationEmail({
  kind: "live_search_done",
  name: "Live search finished",
  when: "A live search (Find new) finishes with results.",
  look: { button: "View results", tone: "accent" },
  sample: { title: "Your live search is ready", body: "12 new creators were found.", link: "#/dashboard/search" },
});
