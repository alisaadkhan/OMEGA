/**
 * Escrow order lifecycle (spec D.3, overnight CP-5). Mirrors escrow.order_transition_allowed (migration 0157); the
 * integration test compares every pair. The database also checks the money behind each step (funded needs the
 * deposit, paid needs the payout posted), so this table alone can never move money.
 */
export const ORDER_STATUSES = [
  "draft", "offer_sent", "awaiting_deposit", "funded", "funded_awaiting_claim", "expired_unclaimed", "in_progress", "delivered",
  "revision_requested", "completed", "completed_payout_on_hold", "clearing", "payout_queued", "paid", "disputed", "refunded", "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  draft: ["offer_sent", "cancelled"],
  offer_sent: ["awaiting_deposit", "cancelled"],
  awaiting_deposit: ["funded", "funded_awaiting_claim", "cancelled"],
  funded_awaiting_claim: ["funded", "expired_unclaimed"],
  expired_unclaimed: ["refunded"],
  funded: ["in_progress", "disputed", "refunded"],
  in_progress: ["delivered", "disputed"],
  delivered: ["revision_requested", "completed", "disputed"],
  revision_requested: ["delivered", "disputed"],
  completed: ["clearing", "completed_payout_on_hold"],
  completed_payout_on_hold: ["clearing"],
  clearing: ["payout_queued"],
  payout_queued: ["paid"],
  disputed: ["in_progress", "completed", "refunded"],
  paid: [],
  refunded: [],
  cancelled: [],
};

export const canMoveOrder = (from: OrderStatus, to: OrderStatus) => ORDER_TRANSITIONS[from].includes(to);
