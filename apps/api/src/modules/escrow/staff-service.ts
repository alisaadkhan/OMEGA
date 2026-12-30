import { sql } from "drizzle-orm";
import type { REVIEW_FLAG_REASONS } from "@mushin/contracts";
import { AppError } from "@mushin/core";
import type { SystemTx } from "@mushin/db";
import { addEvent, balance, isoNow, iso, loadOrder, setStatus } from "./orders";
import { completeOrder, confirmRefund, verifyDeposit } from "./settle";

/**
 * /_omega_ escrow consoles (spec D.5): deposits, refunds, disputes, reviews and the ledger check. Every function runs
 * in the route's transaction, which also writes the staff audit entry; money steps check live money themselves.
 */
type StaffOrderRow = { id: string; title: string; status: string; brand: string; creator: string; gross: string; net: string; updated_at: string };
const STAFF_ORDER = sql`o.id, o.contract_snapshot->>'title' title, o.status, coalesce(nullif(btrim(w.name), ''), 'A brand') brand, c.display_name creator,
  o.gross_minor::text gross, o.net_minor::text net, o.updated_at`;
// Brand names through escrow.brand_names (0159): row security keeps wp.workspaces to its own workspace.
const FROM_ORDERS = sql`escrow.orders o left join lateral escrow.brand_names(array[o.brand_workspace_id]) w on true join gcp.creators c on c.id = o.creator_id`;
export const staffOrder = (r: StaffOrderRow) => ({ id: r.id, title: r.title, status: r.status as never, brand: r.brand, creator: r.creator, grossMinor: Number(r.gross), netMinor: Number(r.net), updatedAt: isoNow(r.updated_at) });

// ── Deposits ────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function listDeposits(tx: SystemTx, status: "submitted" | "verified" | "rejected") {
  const rows = await tx.execute<StaffOrderRow & { sid: string; transfer_reference: string; amount_minor: string; receipt_type: string; sstatus: "submitted" | "verified" | "rejected"; review_note: string | null; created_at: string }>(sql`
    select ${STAFF_ORDER}, d.id sid, d.transfer_reference, d.amount_minor::text amount_minor, d.receipt_type, d.status sstatus, d.review_note, d.created_at
    from escrow.deposit_submissions d join ${FROM_ORDERS} on o.id = d.order_id where d.status = ${status}
    order by d.created_at ${status === "submitted" ? sql`asc` : sql`desc`} limit 100`);
  return rows.map((r) => ({ id: r.sid, order: staffOrder(r), transferReference: r.transfer_reference, amountMinor: Number(r.amount_minor), receiptType: r.receipt_type, status: r.sstatus, reviewNote: r.review_note, createdAt: isoNow(r.created_at) }));
}

export async function depositReceipt(tx: SystemTx, id: string): Promise<{ bytes: Buffer; type: string }> {
  const [r] = await tx.execute<{ receipt: Buffer; receipt_type: string }>(sql`select receipt, receipt_type from escrow.deposit_submissions where id = ${id}`);
  if (!r) throw new AppError("NOT_FOUND", "Receipt not found");
  return { bytes: Buffer.from(r.receipt), type: r.receipt_type };
}

/** Verify (the money is on the statement) or reject (it is not; the brand may send another receipt). */
export async function decideDeposit(tx: SystemTx, id: string, decision: "verify" | "reject", reason: string, staffId: string, now: Date): Promise<{ orderId: string }> {
  const [d] = await tx.execute<{ order_id: string; transfer_reference: string; status: string }>(sql`select order_id, transfer_reference, status from escrow.deposit_submissions where id = ${id} for update`);
  if (!d) throw new AppError("NOT_FOUND", "Deposit not found");
  if (d.status !== "submitted") throw new AppError("CONFLICT", "This deposit was already reviewed.", { reason: "reviewed" });
  const o = await loadOrder(tx, d.order_id, true);
  if (decision === "verify") await verifyDeposit(tx, o, id, d.transfer_reference, staffId, now);
  else {
    await tx.execute(sql`update escrow.deposit_submissions set status = 'rejected', reviewed_by_staff_id = ${staffId}, reviewed_at = ${now.toISOString()}, review_note = ${reason} where id = ${id}`);
    // The reason stays on the deposit row, which only the brand reads (security review of 9449390): not in the shared timeline.
    await addEvent(tx, { orderId: o.id, actor: "staff", actorId: staffId, kind: "deposit_rejected" });
  }
  return { orderId: o.id };
}

// ── Refunds ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Expired unclaimed holds, and funded orders the brand asked to refund before work started. */
export async function refundQueue(tx: SystemTx) {
  const rows = await tx.execute<StaffOrderRow & { refund_requested_at: string | null; hold: string; claim: string }>(sql`
    select ${STAFF_ORDER}, o.refund_requested_at, escrow.balance(o.id, 'escrow_hold')::text hold, escrow.balance(o.id, 'escrow_awaiting_claim')::text claim
    from ${FROM_ORDERS} where o.status = 'expired_unclaimed' or (o.status = 'funded' and o.refund_requested_at is not null) order by o.updated_at limit 100`);
  return rows.map((r) => ({ ...staffOrder(r), refundFrom: r.status === "expired_unclaimed" ? ("escrow_awaiting_claim" as const) : ("escrow_hold" as const), refundMinor: Number(r.status === "expired_unclaimed" ? r.claim : r.hold), requestedAt: iso(r.refund_requested_at) }));
}

export async function refundOrder(tx: SystemTx, orderId: string, transferReference: string, staffId: string): Promise<{ amountMinor: number }> {
  const o = await loadOrder(tx, orderId, true);
  if (!(o.status === "expired_unclaimed" || (o.status === "funded" && o.refund_requested_at))) throw new AppError("CONFLICT", "This order is not waiting for a refund.", { reason: "status" });
  const amount = await confirmRefund(tx, o, transferReference, staffId);
  await setStatus(tx, o.id, "refunded");
  await addEvent(tx, { orderId: o.id, actor: "system", actorId: null, kind: "notice_refunded", body: "MUSHIN returned the full deposit to the brand." });
  return { amountMinor: Number(amount) };
}

// ── Disputes ────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function listDisputes(tx: SystemTx, status: "open" | "resolved") {
  const rows = await tx.execute<StaffOrderRow & { did: string; opened_by_role: "brand" | "creator"; reason: string; details: string; dstatus: "open" | "resolved"; resolution: "full_release" | "full_refund" | "split" | null; creator_share_minor: string | null; created_at: string }>(sql`
    select ${STAFF_ORDER}, x.id did, x.opened_by_role, x.reason, x.details, x.status dstatus, x.resolution, x.creator_share_minor::text creator_share_minor, x.created_at
    from escrow.order_disputes x join ${FROM_ORDERS} on o.id = x.order_id where x.status = ${status}
    order by x.created_at ${status === "open" ? sql`asc` : sql`desc`} limit 100`);
  const ids = rows.map((r) => r.id);
  const deliveries = ids.length ? await tx.execute<{ order_id: string; note: string; links: string[]; created_at: string }>(sql`select order_id, note, links, created_at from escrow.order_deliverables where order_id in ${ids} order by created_at`) : [];
  const messages = ids.length ? await tx.execute<{ order_id: string; actor: string; body: string | null; created_at: string }>(sql`
    select order_id, actor, body, created_at from escrow.order_events where order_id in ${ids} and (kind = 'message' or body is not null) order by id desc limit 1000`) : [];
  return rows.map((r) => ({
    id: r.did, order: staffOrder(r), openedBy: r.opened_by_role, reason: r.reason, details: r.details, status: r.dstatus, resolution: r.resolution,
    creatorShareMinor: r.creator_share_minor === null ? null : Number(r.creator_share_minor), createdAt: isoNow(r.created_at),
    evidence: {
      deliverables: deliveries.filter((x) => x.order_id === r.id).map((x) => ({ note: x.note, links: x.links, at: isoNow(x.created_at) })),
      messages: messages.filter((m) => m.order_id === r.id).slice(0, 50).reverse().map((m) => ({ actor: m.actor, text: m.body ?? "", at: isoNow(m.created_at) })),
    },
  }));
}

/**
 * Full release (the creator is paid in full), full refund (the brand gets everything back) or a split: the creator's
 * share is released with commission and tax taken on that share only, and the rest is refunded (spec case 13). Every
 * posting balances to zero and the holds end at exactly zero.
 */
export async function resolveDispute(tx: SystemTx, id: string, r: { resolution: "full_release" | "full_refund" | "split"; creatorShareMinor?: number | undefined; refundReference?: string | undefined; reason: string }, staffId: string, now: Date) {
  const [x] = await tx.execute<{ order_id: string; status: string }>(sql`select order_id, status from escrow.order_disputes where id = ${id} for update`);
  if (!x) throw new AppError("NOT_FOUND", "Dispute not found");
  if (x.status !== "open") throw new AppError("CONFLICT", "This dispute is already resolved.", { reason: "resolved" });
  const o = await loadOrder(tx, x.order_id, true);
  if (o.status !== "disputed") throw new AppError("CONFLICT", "The order is not in dispute.", { reason: "status" });
  const gross = BigInt(o.gross_minor);
  const by = { actor: "staff" as const, actorId: staffId };
  if (r.resolution !== "full_release" && !r.refundReference) throw new AppError("VALIDATION_FAILED", "Enter the reference of the refund transfer to the brand.", { reason: "refund_reference" });
  let share: bigint | null = null;
  if (r.resolution === "full_release") await completeOrder(tx, o, by, now);
  else if (r.resolution === "full_refund") {
    await confirmRefund(tx, o, r.refundReference as string, staffId);
    await setStatus(tx, o.id, "refunded");
  } else {
    share = BigInt(r.creatorShareMinor ?? 0);
    if (share <= 0n || share >= gross) throw new AppError("VALIDATION_FAILED", "The creator's share must be more than zero and less than the full amount.", { reason: "share" });
    await completeOrder(tx, o, by, now, share);
    await confirmRefund(tx, o, r.refundReference as string, staffId, await balance(tx, o.id, "escrow_hold"));
  }
  await tx.execute(sql`update escrow.order_disputes set status = 'resolved', resolution = ${r.resolution}, creator_share_minor = ${share}, refund_reference = ${r.resolution === "full_release" ? null : r.refundReference},
    resolution_note = ${r.reason}, resolved_by_staff_id = ${staffId}, resolved_at = ${now.toISOString()} where id = ${id}`);
  await addEvent(tx, { orderId: o.id, actor: "staff", actorId: staffId, kind: "dispute_resolved", body: r.reason, detail: { resolution: r.resolution, creatorShareMinor: share === null ? null : Number(share) } });
  return { orderId: o.id };
}

// ── Reviews ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function listReviews(tx: SystemTx, status: "visible" | "flagged" | "hidden", direction: "all" | "brand" | "creator" = "all") {
  // Staff see a review whether or not it is revealed yet (revealed says whether the other side sees it).
  const rows = await tx.execute<{ id: string; order_id: string; title: string; reviewer_role: "brand" | "creator"; rating: number; comment: string; reply: string | null; status: "visible" | "flagged" | "hidden"; moderation_reason: string | null; revealed: boolean; flags: { reason: (typeof REVIEW_FLAG_REASONS)[number]; note: string | null; at: string }[] | null; created_at: string }>(sql`
    select r.id, r.order_id, o.contract_snapshot->>'title' title, r.reviewer_role, r.rating, r.comment, r.reply, r.status, r.moderation_reason,
      (r.revealed_at is not null) revealed,
      (select jsonb_agg(jsonb_build_object('reason', f.reason, 'note', f.note, 'at', f.created_at) order by f.created_at) from escrow.review_flags f where f.review_id = r.id) flags,
      r.created_at
    from escrow.order_reviews r join escrow.orders o on o.id = r.order_id
    where r.status = ${status} ${direction === "all" ? sql`` : sql`and r.reviewer_role = ${direction}`} order by r.created_at desc limit 200`);
  return rows.map((r) => ({
    id: r.id, orderId: r.order_id, orderTitle: r.title, by: r.reviewer_role, rating: r.rating, comment: r.comment, reply: r.reply, status: r.status,
    flags: (r.flags ?? []).map((f) => ({ reason: f.reason, note: f.note ?? "", at: isoNow(f.at) })), revealed: r.revealed, moderationReason: r.moderation_reason, createdAt: isoNow(r.created_at),
  }));
}

/** Hide or restore (with a reason, audited by the route); a review is never edited. Restoring clears a report flag. */
export async function moderateReview(tx: SystemTx, id: string, decision: "hide" | "show", reason: string, staffId: string, now: Date): Promise<{ orderId: string }> {
  const [r] = await tx.execute<{ order_id: string; status: string }>(sql`select order_id, status from escrow.order_reviews where id = ${id} for update`);
  if (!r) throw new AppError("NOT_FOUND", "Review not found");
  const status = decision === "hide" ? "hidden" : "visible";
  if (r.status === status) throw new AppError("CONFLICT", `This review is already ${status}.`, { reason: "same" });
  await tx.execute(sql`update escrow.order_reviews set status = ${status}, moderated_by_staff_id = ${staffId}, moderated_at = ${now.toISOString()}, moderation_reason = ${reason} where id = ${id}`);
  return { orderId: r.order_id };
}

// ── Ledger check ────────────────────────────────────────────────────────────────────────────────────────────────────
/** Every order's ledger sums to exactly zero and no holding balance is negative (spec acceptance: zero-sum). */
export async function reconcile(tx: SystemTx, now: Date) {
  const [counts] = await tx.execute<{ orders: number; postings: number }>(sql`select (select count(*)::int from escrow.orders) orders, (select count(*)::int from escrow.ledger_postings) postings`);
  const unbalanced = await tx.execute<{ order_id: string; s: string }>(sql`select order_id, sum(delta_minor)::text s from escrow.ledger_entries group by order_id having sum(delta_minor) <> 0 limit 100`);
  const negative = await tx.execute<{ order_id: string; account: string; s: string }>(sql`
    select order_id, account, sum(delta_minor)::text s from escrow.ledger_entries
    where account in ('escrow_hold', 'escrow_awaiting_claim', 'creator_payable', 'payable_awaiting_claim') group by order_id, account having sum(delta_minor) < 0 limit 100`);
  const totals = await tx.execute<{ account: string; s: string }>(sql`select account, sum(delta_minor)::text s from escrow.ledger_entries group by account order by account`);
  return {
    orders: counts?.orders ?? 0, postings: counts?.postings ?? 0,
    unbalanced: unbalanced.map((u) => ({ orderId: u.order_id, sumMinor: Number(u.s) })),
    negativeHolds: negative.map((n) => ({ orderId: n.order_id, account: n.account, balanceMinor: Number(n.s) })),
    totals: Object.fromEntries(totals.map((t) => [t.account, Number(t.s)])),
    checkedAt: now.toISOString(),
  };
}

// ── Payout queue ────────────────────────────────────────────────────────────────────────────────────────────────────
/** How many paid orders the Paid tab lists (newest first); the open buckets are never cut. */
export const PAID_HISTORY = 300;

// Stage 4 (26 Dec): one window of 300 rows, newest first, used to hold every bucket, so once 300 orders were paid a payout
// waiting longer than that left Ready and every count stopped at the window. Open payouts are now all listed, oldest
// first; only the Paid history is cut, and its count comes from the whole table.
export async function payoutQueue(tx: SystemTx, filter: "ready" | "awaiting_claim" | "cooldown" | "paid", now: Date, paidLimit = PAID_HISTORY) {
  const rows = await tx.execute<StaffOrderRow & { payable: string; held: string; mid: string | null; rail: string | null; last4: string | null; title_on_account: string | null; verified_at: string | null; cooldown_until: string | null; owners: number; paid_at: string | null; paid_ref: string | null; paid: string | null }>(sql`
    select ${STAFF_ORDER}, escrow.balance(o.id, 'creator_payable')::text payable, escrow.balance(o.id, 'payable_awaiting_claim')::text held,
      m.id mid, m.rail, m.identifier_last4 last4, m.account_title title_on_account, m.verified_at, m.cooldown_until,
      own.n owners, po.created_at paid_at, po.transfer_reference paid_ref, po.amount_minor::text paid
    from ${FROM_ORDERS}
    -- The creator's verified owner accounts (security review of 9449390): a method is shown only when there is exactly
    -- one, the same rule as verifiedOwnerAccount and escrow.payouts_guard (0160); two or more wait for staff.
    left join lateral (select (array_agg(distinct a.id))[1] id, count(distinct a.id)::int n
      from creator.claims k join gcp.creator_profiles p on p.id = k.profile_id join creator.accounts a on a.id = k.account_id
      where p.creator_id = o.creator_id and a.status = 'active' and k.relationship = 'owner' and k.state in ('verified_anchor', 'auto_verified_via_anchor')) own on true
    left join escrow.payout_methods m on m.creator_account_id = own.id and own.n = 1 and m.revoked_at is null
    left join escrow.payouts po on po.order_id = o.id
    where o.status in ('payout_queued', 'completed_payout_on_hold')
      or o.id in (select id from escrow.orders where status = 'paid' order by updated_at desc limit ${paidLimit})
    order by o.updated_at`);
  const [paid] = await tx.execute<{ n: number }>(sql`select count(*)::int n from escrow.orders where status = 'paid'`);
  const bucket = (r: (typeof rows)[number]) => {
    if (r.status === "paid") return "paid";
    if (r.status === "completed_payout_on_hold" || r.owners > 1) return "awaiting_claim";
    const ready = r.mid && r.verified_at && r.cooldown_until && new Date(r.cooldown_until).getTime() <= now.getTime();
    return ready ? "ready" : "cooldown";
  };
  const counts = { ready: 0, awaiting_claim: 0, cooldown: 0, paid: 0 };
  for (const r of rows) if (r.status !== "paid") counts[bucket(r)] += 1;
  counts.paid = paid?.n ?? 0;
  return {
    counts,
    payouts: (filter === "paid" ? [...rows].reverse() : rows).filter((r) => bucket(r) === filter).map((r) => ({
      order: staffOrder(r),
      amountMinor: Number(r.paid ?? (r.status === "completed_payout_on_hold" ? r.held : r.payable)),
      method: r.mid ? { id: r.mid, rail: r.rail as never, last4: r.last4 ?? "", accountTitle: r.title_on_account ?? "", verified: r.verified_at !== null, cooldownUntil: isoNow(r.cooldown_until as string) } : null,
      paidAt: iso(r.paid_at), transferReference: r.paid_ref, ownerAmbiguous: r.status !== "paid" && r.owners > 1,
    })),
  };
}
