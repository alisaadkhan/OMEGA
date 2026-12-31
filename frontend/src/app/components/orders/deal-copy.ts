import type { DealAction, OrderSummary } from "@mushin/contracts";

/**
 * Words and money for escrow orders (Stage 3), kept free of React so they can be unit-tested. Amounts are whole paisa
 * (1 rupee = 100 paisa) everywhere; the breakdown repeats the server's rounding exactly (commission from the gross,
 * tax from what is left, both rounded down, the creator keeps the remainder), so the checkout shows what will be charged.
 */
export type OrderStatus = OrderSummary["status"];

export function rupees(minor: number): string {
  const whole = Math.floor(minor / 100);
  const paisa = minor % 100;
  return `Rs ${whole.toLocaleString("en-PK")}${paisa ? `.${String(paisa).padStart(2, "0")}` : ""}`;
}

/** "15,000" or "15000.50" → 1500050 paisa; null for anything that is not a plain amount with at most 2 decimals. */
export function rupeesToMinor(text: string): number | null {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.trim().replace(/,/g, ""));
  if (!m?.[1]) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

export function breakdown(grossMinor: number, commissionBps: number, taxBps: number) {
  const commissionMinor = Math.floor((grossMinor * commissionBps) / 10_000);
  const taxMinor = Math.floor(((grossMinor - commissionMinor) * taxBps) / 10_000);
  return { grossMinor, commissionMinor, taxMinor, netMinor: grossMinor - commissionMinor - taxMinor };
}

/**
 * Who in a brand workspace may send an escrow offer, accept a creator's custom offer or move money: the owner or an
 * admin. The server enforces the same rule (requireBrandManager, apps/api/src/modules/escrow/orders.ts); this only
 * spares a member from filling in a form the server will refuse.
 */
export const canManageDeals = (role: string | null | undefined): boolean => role === "owner" || role === "admin";

export const percent = (bps: number) => `${(bps / 100).toLocaleString("en-PK", { maximumFractionDigits: 2 })}%`;

type Tone = "ok" | "wait" | "bad" | "plain" | "info";
export const STATUS_COPY: Record<OrderStatus, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "plain" },
  offer_sent: { label: "Offer sent", tone: "wait" },
  awaiting_deposit: { label: "Waiting for deposit", tone: "wait" },
  funded: { label: "Funded", tone: "ok" },
  funded_awaiting_claim: { label: "Funded, waiting for the creator", tone: "wait" },
  expired_unclaimed: { label: "Not claimed: refund due", tone: "bad" },
  in_progress: { label: "In progress", tone: "info" },
  delivered: { label: "Delivered", tone: "info" },
  revision_requested: { label: "Revision requested", tone: "wait" },
  completed: { label: "Completed", tone: "ok" },
  completed_payout_on_hold: { label: "Completed, payout on hold", tone: "wait" },
  clearing: { label: "Completed, payment clearing", tone: "ok" },
  payout_queued: { label: "Completed, payout queued", tone: "ok" },
  paid: { label: "Paid", tone: "ok" },
  disputed: { label: "In dispute", tone: "bad" },
  refunded: { label: "Refunded", tone: "plain" },
  cancelled: { label: "Cancelled", tone: "plain" },
};
export const TONE_CLASS: Record<Tone, string> = {
  ok: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  wait: "bg-amber-50 text-amber-900 ring-amber-200",
  bad: "bg-rose-50 text-rose-800 ring-rose-200",
  plain: "bg-slate-100 text-slate-700 ring-slate-200",
  info: "bg-sky-50 text-sky-900 ring-sky-200",
};

/** Button words for each step the server offers; destructive ones ask again before they run. */
export const ACTION_COPY: Record<DealAction, { label: string; confirm?: string }> = {
  fund_now: { label: "Fund now", confirm: "The creator has not claimed their profile yet. Your deposit is held by MUSHIN for up to 14 days for them to claim it, then refunded in full if they don't." },
  submit_deposit: { label: "Send deposit receipt" },
  cancel: { label: "Cancel order", confirm: "Cancel this order? Nothing has been paid, so nothing is charged." },
  request_refund: { label: "Ask for a refund", confirm: "Work has not started, so MUSHIN returns your full deposit to the account it came from. The order ends." },
  approve: { label: "Approve and release payment", confirm: "Approving releases the payment to the creator. This cannot be undone." },
  request_revision: { label: "Ask for a revision" },
  accept: { label: "Accept offer" },
  decline: { label: "Decline" },
  start: { label: "Start work" },
  deliver: { label: "Deliver work" },
  dispute: { label: "Open a dispute" },
  message: { label: "Send" },
  change_request: { label: "Propose a change" },
  answer_change: { label: "Answer change" },
  review: { label: "Leave a review" },
  reply_review: { label: "Reply to the review" },
  flag_review: { label: "Report the review" },
};

export const DISPUTE_REASONS = [
  ["not_delivered", "The work was not delivered"],
  ["not_as_agreed", "The work is not what we agreed"],
  ["late", "The work is late"],
  ["payment", "A payment problem"],
  ["other", "Something else"],
] as const;

export const RAILS = [
  ["raast", "Raast (IBAN)"],
  ["ibft", "Bank account (IBFT)"],
  ["jazzcash", "JazzCash"],
  ["easypaisa", "Easypaisa"],
  ["nayapay", "NayaPay"],
] as const;

/** A timer the person should see: hours or days left, in plain words; null once it has passed. */
export function timeLeft(iso: string | null, now = Date.now()): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return null;
  const h = Math.ceil(ms / 3_600_000);
  return h <= 48 ? `${h} hour${h === 1 ? "" : "s"}` : `${Math.ceil(h / 24)} days`;
}

/** Text that was written in the workroom had contact details removed by MUSHIN (the server marks the replacements). */
export const MASKED = /\[(phone|email|messaging link|payment link|handle) hidden\]/;

/**
 * The five steps of a deal as both sides see them (owner's "Open Deal" mockup, 30 Dec): how many are done, from the
 * order status. Null for an order that left the path (cancelled, refunded, disputed, unclaimed), which shows no bar.
 */
export const DEAL_STEPS = ["Deposit paid", "Posts & files", "Brand review", "Safety hold", "Payout released"] as const;
const DONE_BY_STATUS: Partial<Record<OrderStatus, number>> = {
  draft: 0, offer_sent: 0, awaiting_deposit: 0, funded_awaiting_claim: 1, funded: 1, in_progress: 1, revision_requested: 1,
  delivered: 2, completed: 3, completed_payout_on_hold: 3, clearing: 3, payout_queued: 4, paid: 5,
};
export function dealProgress(status: OrderStatus): { done: number; current: number; pct: number } | null {
  const done = DONE_BY_STATUS[status];
  if (done === undefined) return null;
  return { done, current: Math.min(done + 1, DEAL_STEPS.length), pct: Math.round((done / DEAL_STEPS.length) * 100) };
}

/** A short, readable deal number from its id ("#0B7D7C3E"); the full id stays in the address. */
export const dealNumber = (id: string) => `#${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
