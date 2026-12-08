import { staffAlertEmail } from "./_staff-alert";

/** Staff alert: YouTube data near the 30-day limit. Sent when: A YouTube channel's data reaches day 27 of 30 without a refresh. */
export const staffAlertYoutubeClearingEmail = staffAlertEmail({
  kind: "youtube_clearing",
  name: "YouTube data near the 30-day limit",
  when: "A YouTube channel's data reaches day 27 of 30 without a refresh.",
  look: { button: "Open YouTube Creators", badge: { text: "Day 27 of 30", tone: "warning" } },
  sample: { title: "YouTube data needs a refresh", body: "3 channels reach the 30-day limit in 3 days.", link: "#youtube" },
});
