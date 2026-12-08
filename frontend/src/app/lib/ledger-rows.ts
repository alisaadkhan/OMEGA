type Row = { id: string; kind: string; amount: number; action?: string | null; createdAt: string };

/**
 * Billing history without doubled lines (QA 9 Dec: each search showed "reserved -50" and "spent -50", which reads like
 * two charges). A hold that was later charged shows only the charge; a hold that was given back shows neither line,
 * since no credits moved. A hold still open stays. The ledger does not name the hold a charge belongs to, so each
 * charge or return is paired with the nearest earlier hold of the same action and amount.
 */
export function collapseHolds<T extends Row>(entries: T[]): T[] {
  const byTime = [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const hidden = new Set<string>();
  const open: T[] = [];
  for (const e of byTime) {
    if (e.kind === "reserve") {
      open.push(e);
      continue;
    }
    if (e.kind !== "spend" && e.kind !== "release") continue;
    const i = open.findIndex((h) => h.action === e.action && Math.abs(h.amount) === Math.abs(e.amount));
    if (i < 0) continue;
    const [hold] = open.splice(i, 1);
    if (hold) hidden.add(hold.id);
    if (e.kind === "release") hidden.add(e.id);
  }
  return entries.filter((e) => !hidden.has(e.id));
}
