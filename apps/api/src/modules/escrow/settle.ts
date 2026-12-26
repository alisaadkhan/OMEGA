import { sql } from "drizzle-orm";
import { AppError } from "@mushin/core";
import type { SystemTx } from "@mushin/db";
import { railFor } from "./manual-rail";
import { splitGross, type Split } from "./money";
import { addEvent, balance, splitOf, verifiedOwnerAccount, setStatus, type Actor, type OrderRow } from "./orders";
import { requireLiveMoney } from "./policy";
import { claimResolved, entriesJson, payableResolved, release, type Posting } from "./postings";

/**
 * The money steps (Stage 3). Each runs inside the caller's transaction, after the order row is locked, checks that live
 * money is on, and writes one balanced posting through escrow.post (zero-sum, idempotent per order and step, holds
 * never below zero, a bank / wallet reference used once). The order's status change is checked again by the database
 * against the ledger (orders_guard), so a status can never claim money that was not posted.
 */
export async function post(tx: SystemTx, orderId: string, p: Posting, staffId: string | null = null): Promise<string> {
  try {
    const [r] = await tx.execute<{ id: string }>(sql`select escrow.post(${orderId}::uuid, ${p.kind}, ${p.idempotencyKey}, ${p.externalRef}, ${entriesJson(p)}::jsonb, ${staffId}::uuid) id`);
    return r?.id ?? "";
  } catch (err) {
    const pg = (err as { cause?: { code?: string; constraint_name?: string } }).cause;
    if (pg?.code === "23505" && /external_ref/.test(pg.constraint_name ?? "")) throw new AppError("CONFLICT", "This transfer reference was already used for another payment.", { reason: "reference_used" });
    throw err;
  }
}

type By = { actor: Actor; actorId: string | null };
const lines = (...l: { label: string; kind: "deposit" | "pass_through" | "commission" | "tax" | "refund"; amountMinor: bigint }[]) =>
  JSON.stringify(l.filter((x) => x.amountMinor > 0n).map((x) => ({ ...x, amountMinor: Number(x.amountMinor) })));
async function invoice(tx: SystemTx, orderId: string, kind: "deposit_receipt" | "commission_invoice" | "creator_statement", body: string, total: bigint) {
  await tx.execute(sql`insert into escrow.order_invoices (order_id, kind, lines, total_minor) values (${orderId}, ${kind}, ${body}::jsonb, ${total}) on conflict (order_id, kind) do nothing`);
}

/** Staff matched the brand's transfer on the statement: the deposit enters escrow (or is held until the creator accepts). */
export async function verifyDeposit(tx: SystemTx, o: OrderRow, submissionId: string, transferReference: string, staffId: string, now: Date): Promise<void> {
  const p = await requireLiveMoney(tx);
  if (o.status !== "awaiting_deposit") throw new AppError("CONFLICT", "This order is not waiting for a deposit.", { reason: "status" });
  const split = splitOf(o);
  const accepted = o.creator_accepted_at !== null;
  const { posting } = railFor(p.pilot_payment_mode).verifyDeposit({ orderId: o.id, split, transferReference, confirmedByStaffId: staffId, creatorAccepted: accepted });
  const postingId = await post(tx, o.id, posting, staffId);
  await tx.execute(sql`update escrow.deposit_submissions set status = 'verified', reviewed_by_staff_id = ${staffId}, reviewed_at = ${now.toISOString()}, review_note = 'Matched on the statement', posting_id = ${postingId} where id = ${submissionId}`);
  if (accepted) await setStatus(tx, o.id, "funded");
  else await setStatus(tx, o.id, "funded_awaiting_claim", sql`, claim_expires_at = ${new Date(now.getTime() + p.unclaimed_expiry_days * 86_400_000).toISOString()}`);
  await invoice(tx, o.id, "deposit_receipt", lines(
    { label: "Creator's fee, held in escrow", kind: "pass_through", amountMinor: split.netMinor },
    { label: "MUSHIN commission", kind: "commission", amountMinor: split.commissionMinor },
    { label: "Tax withheld", kind: "tax", amountMinor: split.taxMinor },
  ), split.grossMinor);
  await addEvent(tx, { orderId: o.id, actor: "staff", actorId: staffId, kind: "deposit_verified" });
  await addEvent(tx, { orderId: o.id, actor: "system", actorId: null, kind: "notice_funds_secured", body: accepted ? "Funds secured with MUSHIN: safe to produce." : "Funds are held for the creator until they claim their profile and accept." });
}

/** The creator (now verified) answers a deposit that was held for them: accepted, or declined (then refunded in full). */
export async function resolveClaimHold(tx: SystemTx, o: OrderRow, now: Date, accepted: boolean): Promise<void> {
  await requireLiveMoney(tx);
  await post(tx, o.id, claimResolved(o.id, splitOf(o)));
  await setStatus(tx, o.id, "funded", accepted ? sql`, creator_accepted_at = ${now.toISOString()}` : sql``);
}

/**
 * Work accepted (brand approval, the auto-release timer, or a dispute decision): escrow splits into MUSHIN's commission,
 * tax and the creator's payable. With `creatorShareMinor` (a dispute split) only that share is released, commission
 * and tax taken on it alone; the rest stays in escrow for the refund the caller posts next.
 */
export async function completeOrder(tx: SystemTx, o: OrderRow, by: By, now: Date, creatorShareMinor?: bigint): Promise<Split> {
  const p = await requireLiveMoney(tx);
  const split = creatorShareMinor === undefined ? splitOf(o) : splitGross(creatorShareMinor, o.commission_bps, o.tax_bps);
  const owner = await verifiedOwnerAccount(tx, o.creator_id);
  await post(tx, o.id, release(o.id, split, owner !== null));
  await tx.execute(sql`update escrow.order_milestones set status = 'approved' where order_id = ${o.id} and status = 'delivered'`);
  await setStatus(tx, o.id, "completed", sql`, auto_complete_at = null`);
  await invoice(tx, o.id, "commission_invoice", lines(
    { label: "MUSHIN commission", kind: "commission", amountMinor: split.commissionMinor },
    { label: "Tax withheld", kind: "tax", amountMinor: split.taxMinor },
  ), split.commissionMinor + split.taxMinor);
  await invoice(tx, o.id, "creator_statement", lines({ label: "Paid to the creator (passed through, not MUSHIN revenue)", kind: "pass_through", amountMinor: split.netMinor }), split.netMinor);
  await addEvent(tx, { orderId: o.id, actor: by.actor, actorId: by.actorId, kind: "completed", detail: { releasedMinor: Number(split.grossMinor) } });
  if (owner) await startClearing(tx, o.id, p.clearance_window_hours, now);
  else {
    await setStatus(tx, o.id, "completed_payout_on_hold");
    await addEvent(tx, { orderId: o.id, actor: "system", actorId: null, kind: "notice_payout_on_hold", body: "The creator is paid once their account is verified and a payout method is set up." });
  }
  return split;
}

export async function startClearing(tx: SystemTx, orderId: string, hours: number, now: Date): Promise<void> {
  await setStatus(tx, orderId, "clearing", sql`, clearance_at = ${new Date(now.getTime() + hours * 3_600_000).toISOString()}`);
}

/** A held payable reaches the creator once they are the verified owner (the timer job calls this). */
export async function releaseHeldPayable(tx: SystemTx, o: OrderRow, now: Date): Promise<boolean> {
  const p = await requireLiveMoney(tx);
  if (!(await verifiedOwnerAccount(tx, o.creator_id))) return false;
  const held = await balance(tx, o.id, "payable_awaiting_claim");
  if (held > 0n) await post(tx, o.id, payableResolved(o.id, { ...splitOf(o), netMinor: held }));
  await startClearing(tx, o.id, p.clearance_window_hours, now);
  await addEvent(tx, { orderId: o.id, actor: "system", actorId: null, kind: "payout_hold_released" });
  return true;
}

/** Staff sent the refund by hand: the hold that has the money pays the brand back. */
export async function confirmRefund(tx: SystemTx, o: OrderRow, transferReference: string, staffId: string, amountMinor?: bigint): Promise<bigint> {
  const p = await requireLiveMoney(tx);
  const from = o.status === "expired_unclaimed" ? "escrow_awaiting_claim" : "escrow_hold";
  const held = await balance(tx, o.id, from);
  const amount = amountMinor ?? held;
  if (amount <= 0n || amount > held) throw new AppError("CONFLICT", "Nothing is held to refund.", { reason: "nothing_held" });
  const { posting } = railFor(p.pilot_payment_mode).processRefund({ orderId: o.id, amountMinor: amount, transferReference, confirmedByStaffId: staffId, from });
  await post(tx, o.id, posting, staffId);
  await addEvent(tx, { orderId: o.id, actor: "staff", actorId: staffId, kind: "refund_sent", detail: { amountMinor: Number(amount) } });
  return amount;
}
