/**
 * The search on screen survives leaving the Search page (owner, 29 Nov: "when I reach out or go to another page, keep my
 * search unless I reload or close the site, as long as I'm signed in"). Kept in memory only: a reload, closing the tab or
 * signing out forgets it, and it belongs to one signed-in person.
 */
export type SearchSnapshot<R> = {
  query: string;
  platform: string;
  city: string | null;
  niche: string | null;
  followerBand: string | null;
  request: R | null;
  view: string;
  sortKey: string;
  mode: "fast" | "live";
  liveJob: string | null;
  scrollY: number;
};

let memory: { userId: string; snap: SearchSnapshot<unknown> } | null = null;

export function rememberSearch<R>(userId: string, snap: SearchSnapshot<R>): void {
  memory = { userId, snap };
}

export function recallSearch<R>(userId: string | undefined): SearchSnapshot<R> | null {
  return userId && memory?.userId === userId ? (memory.snap as SearchSnapshot<R>) : null;
}

export function forgetSearch(): void {
  memory = null;
}
