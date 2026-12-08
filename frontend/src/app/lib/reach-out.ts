/**
 * "Reach out" on a creator profile (owner, 22 Nov) opens the campaign's Outreach page with that creator selected.
 * Emails always go out from a campaign, so the conversation is logged there. The dashboard listens for this event.
 */
export const REACH_OUT_EVENT = "mushin:reach-out";
/** compose: open the campaign's Messages with a new email to this creator (Approach, owner 9 Dec). */
export type ComposeTo = { id: string; name: string; cost: number };
export type ReachOut = { campaignId: string; creatorId: string; compose?: ComposeTo };
export function requestReachOut(detail: ReachOut): void {
  window.dispatchEvent(new CustomEvent<ReachOut>(REACH_OUT_EVENT, { detail }));
}

/** The next free "Untitled N" campaign name: one more than the highest number already used. */
export function nextUntitled(names: string[]): string {
  const used = names.map((n) => /^Untitled (\d+)$/.exec(n.trim())?.[1]).filter((x): x is string => x !== undefined).map(Number);
  return `Untitled ${used.length ? Math.max(...used) + 1 : 1}`;
}
