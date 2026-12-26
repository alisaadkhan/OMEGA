import { sql } from "drizzle-orm";
import { AppError, encryptSecret, sha256Hex } from "@mushin/core";
import type { addPayoutMethodSchema, PayoutsSummary } from "@mushin/contracts";
import type { Db, SystemTx } from "@mushin/db";
import type { z } from "zod";
import { railFor } from "./manual-rail";
import { addEvent, creatorsOf, iso, isoNow, loadOrder, setStatus, verifiedOwners } from "./orders";
import { readPolicy, requireLiveMoney } from "./policy";
import { post } from "./settle";

/**
 * Creator payouts (spec §8.12 / D.3 / D.5). Where a creator is paid: encrypted with DATA_ENCRYPTION_KEY (only the last 4
 * characters are kept readable), changed only after a recent sign-in, every change starts the policy cooldown (the
 * database enforces it) and logs an alert to the account's sign-in address (logged only: MUSHIN sends no creator email
 * yet). Payouts go only to the verified owner's verified method after its cooldown; staff send them by hand.
 */
export const RECENT_SIGN_IN_MINUTES = 15;
export type CreatorIdentity = { userId: string; email: string; signedInAt?: number | undefined };

export function requireRecentSignIn(id: CreatorIdentity, now: Date): void {
  if (id.signedInAt === undefined || now.getTime() - id.signedInAt * 1000 > RECENT_SIGN_IN_MINUTES * 60_000) {
    throw new AppError("FORBIDDEN", "For your security, sign in again before changing where you are paid.", { reason: "reauth_required" });
  }
}

type MethodRow = { id: string; rail: "raast" | "ibft" | "jazzcash" | "easypaisa" | "nayapay"; identifier_last4: string; account_title: string; verified_at: string | null; cooldown_until: string; created_at: string };
async function activeMethod(tx: SystemTx, accountId: string): Promise<MethodRow | null> {
  const [m] = await tx.execute<MethodRow>(sql`
    select id, rail, identifier_last4, account_title, verified_at, cooldown_until, created_at from escrow.payout_methods where creator_account_id = ${accountId} and revoked_at is null`);
  return m ?? null;
}
const methodView = (m: MethodRow, now: Date) => ({
  id: m.id, rail: m.rail, last4: m.identifier_last4, accountTitle: m.account_title, verified: m.verified_at !== null,
  cooldownUntil: isoNow(m.cooldown_until), coolingDown: new Date(m.cooldown_until).getTime() > now.getTime(), createdAt: isoNow(m.created_at),
});

async function ownerAccount(tx: SystemTx, userId: string): Promise<{ accountId: string; ownerOf: string[] }> {
  const c = await creatorsOf(tx, userId);
  if (!c.accountId) throw new AppError("FORBIDDEN", "Create your creator account first.", { reason: "no_account" });
  return { accountId: c.accountId, ownerOf: c.ownerOf };
}

export function createPayouts(d: { db: Db; encryptionKey: Buffer; clock?: () => Date }) {
  const now = () => (d.clock ?? (() => new Date()))();

  async function summary(id: CreatorIdentity): Promise<PayoutsSummary> {
    return d.db.withSystem(async (tx) => {
      const policy = await readPolicy(tx);
      const { accountId, ownerOf } = await ownerAccount(tx, id.userId);
      const t = now();
      const bal = { heldMinor: 0, pendingClearanceMinor: 0, availableMinor: 0, onHoldMinor: 0, paidMinor: 0 };
      const history: PayoutsSummary["history"] = [];
      if (ownerOf.length) {
        const rows = await tx.execute<{ status: string; account: string; s: string }>(sql`
          select o.status, e.account, sum(e.delta_minor)::text s from escrow.ledger_entries e join escrow.orders o on o.id = e.order_id
          where o.creator_id in ${ownerOf} group by o.status, e.account`);
        for (const r of rows) {
          const v = Number(r.s);
          if (r.account === "escrow_hold" || r.account === "escrow_awaiting_claim") bal.heldMinor += v;
          else if (r.account === "payable_awaiting_claim") bal.onHoldMinor += v;
          else if (r.account === "payout_disbursed") bal.paidMinor += v;
          else if (r.account === "creator_payable") {
            if (r.status === "payout_queued") bal.availableMinor += v;
            else bal.pendingClearanceMinor += v;
          }
        }
        const done = await tx.execute<{ id: string; title: string; status: PayoutsSummary["history"][number]["status"]; net: string; paid: string | null; paid_at: string | null; ref: string | null }>(sql`
          select o.id, o.contract_snapshot->>'title' title, o.status,
            (escrow.balance(o.id, 'creator_payable') + escrow.balance(o.id, 'payable_awaiting_claim') + escrow.balance(o.id, 'payout_disbursed'))::text net, po.amount_minor::text paid, po.created_at paid_at, po.transfer_reference ref
          from escrow.orders o left join escrow.payouts po on po.order_id = o.id
          where o.creator_id in ${ownerOf} and o.status in ('completed', 'completed_payout_on_hold', 'clearing', 'payout_queued', 'paid')
          order by o.updated_at desc limit 100`);
        for (const r of done) {
          history.push({ orderId: r.id, title: r.title, amountMinor: Number(r.paid ?? r.net), status: r.status, paidAt: iso(r.paid_at), referenceLast4: r.ref ? r.ref.slice(-4) : null });
        }
      }
      const m = await activeMethod(tx, accountId);
      const events = await tx.execute<{ kind: "added" | "verified" | "revoked"; created_at: string }>(sql`
        select kind, created_at from escrow.payout_method_events where creator_account_id = ${accountId} order by created_at desc limit 20`);
      return {
        liveMoney: policy.live_money_enabled, verifiedCreator: ownerOf.length > 0, balances: bal, method: m ? methodView(m, t) : null,
        recentSignInMinutes: RECENT_SIGN_IN_MINUTES, history, methodEvents: events.map((e) => ({ kind: e.kind, at: isoNow(e.created_at) })),
      };
    });
  }

  const alert = (tx: SystemTx, accountId: string, methodId: string, kind: "added" | "verified" | "revoked", recipientEmail: string | null, staffId: string | null = null) =>
    tx.execute(sql`insert into escrow.payout_method_events (creator_account_id, payout_method_id, kind, recipient_hash, staff_id)
      values (${accountId}, ${methodId}, ${kind}, ${recipientEmail ? sha256Hex(recipientEmail.trim().toLowerCase()) : null}, ${staffId})`);

  /** A new destination replaces the old one (revoked); the new one waits for staff verification and the cooldown. */
  async function addMethod(id: CreatorIdentity, input: z.output<typeof addPayoutMethodSchema>): Promise<PayoutsSummary> {
    requireRecentSignIn(id, now());
    await d.db.withSystem(async (tx) => {
      const { accountId, ownerOf } = await ownerAccount(tx, id.userId);
      if (!ownerOf.length) throw new AppError("FORBIDDEN", "Verify that one of your accounts is yours before adding a payout method.", { reason: "not_verified" });
      await tx.execute(sql`select 1 from creator.accounts where id = ${accountId} for update`);
      const old = await activeMethod(tx, accountId);
      if (old) {
        await tx.execute(sql`update escrow.payout_methods set revoked_at = ${now().toISOString()} where id = ${old.id}`);
        await alert(tx, accountId, old.id, "revoked", id.email);
      }
      const enc = Buffer.from(encryptSecret(input.accountIdentifier, d.encryptionKey), "utf8");
      const [m] = await tx.execute<{ id: string }>(sql`
        insert into escrow.payout_methods (creator_account_id, rail, account_identifier_enc, identifier_last4, account_title, cooldown_until)
        values (${accountId}, ${input.rail}, ${enc}, ${input.accountIdentifier.slice(-4)}, ${input.accountTitle}, ${now().toISOString()}) returning id`);
      if (!m) throw new Error("payout method insert returned no row");
      await alert(tx, accountId, m.id, "added", id.email);
    });
    return summary(id);
  }

  async function revokeMethod(id: CreatorIdentity): Promise<PayoutsSummary> {
    requireRecentSignIn(id, now());
    await d.db.withSystem(async (tx) => {
      const { accountId } = await ownerAccount(tx, id.userId);
      const m = await activeMethod(tx, accountId);
      if (!m) throw new AppError("NOT_FOUND", "No payout method to remove.");
      await tx.execute(sql`update escrow.payout_methods set revoked_at = ${now().toISOString()} where id = ${m.id}`);
      await alert(tx, accountId, m.id, "revoked", id.email);
    });
    return summary(id);
  }

  // ── Staff ───────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Staff checked the account title against the creator (by phone or a statement); the cooldown still applies. */
  async function verifyMethod(tx: SystemTx, methodId: string, staffId: string): Promise<{ accountId: string }> {
    const [m] = await tx.execute<{ creator_account_id: string; verified_at: string | null; revoked_at: string | null }>(sql`
      select creator_account_id, verified_at, revoked_at from escrow.payout_methods where id = ${methodId} for update`);
    if (!m) throw new AppError("NOT_FOUND", "Payout method not found");
    if (m.revoked_at) throw new AppError("CONFLICT", "This payout method was replaced or removed.", { reason: "revoked" });
    if (m.verified_at) throw new AppError("CONFLICT", "This payout method is already verified.", { reason: "already" });
    await tx.execute(sql`update escrow.payout_methods set verified_at = ${now().toISOString()}, verified_by_staff_id = ${staffId} where id = ${methodId}`);
    await alert(tx, m.creator_account_id, methodId, "verified", null, staffId);
    return { accountId: m.creator_account_id };
  }

  /**
   * Staff sent the payout by hand: record it (the database refuses an unverified, revoked or cooling method, a method
   * that is not the verified owner's, or an amount other than what the order owes), post it, mark the order paid.
   */
  async function confirmPayout(tx: SystemTx, orderId: string, c: { transferReference: string; staffId: string; receipt: { bytes: Buffer; type: string } | null }): Promise<{ amountMinor: number }> {
    const p = await requireLiveMoney(tx);
    const o = await loadOrder(tx, orderId, true);
    if (o.status !== "payout_queued") throw new AppError("CONFLICT", "This order is not waiting for a payout.", { reason: "status" });
    const owners = await verifiedOwners(tx, o.creator_id);
    if (owners.length > 1) throw new AppError("CONFLICT", "This creator has more than one verified owner account. Settle it in Creator Claims before paying.", { reason: "owner_ambiguous" });
    const owner = owners[0] ?? null;
    const m = owner ? await activeMethod(tx, owner.accountId) : null;
    if (!m) throw new AppError("CONFLICT", "The creator has no payout method yet.", { reason: "no_method" });
    const [owed] = await tx.execute<{ b: string }>(sql`select escrow.balance(${o.id}::uuid, 'creator_payable')::text b`);
    const amount = BigInt(owed?.b ?? "0");
    railFor(p.pilot_payment_mode).initiatePayout(o.id);
    const { posting } = railFor(p.pilot_payment_mode).verifyPayout({ orderId: o.id, amountMinor: amount, transferReference: c.transferReference, confirmedByStaffId: c.staffId });
    try {
      await tx.execute(sql`insert into escrow.payouts (order_id, payout_method_id, amount_minor, status, transfer_reference, confirmed_by_staff_id, receipt, receipt_type)
        values (${o.id}, ${m.id}, ${amount}, 'sent', ${c.transferReference}, ${c.staffId}, ${c.receipt?.bytes ?? null}, ${c.receipt?.type ?? null})`);
    } catch (err) {
      const msg = String((err as { cause?: { message?: string } }).cause?.message ?? "");
      if (/cooldown|not verified|revoked/.test(msg)) throw new AppError("CONFLICT", "The payout method is not verified yet or is still in its security cooldown.", { reason: "method_not_ready" });
      if (/verified owner/.test(msg)) throw new AppError("CONFLICT", "Only the creator's verified owner can be paid.", { reason: "not_owner" });
      throw err;
    }
    await post(tx, o.id, posting, c.staffId);
    await setStatus(tx, o.id, "paid");
    await addEvent(tx, { orderId: o.id, actor: "staff", actorId: c.staffId, kind: "payout_sent", detail: { amountMinor: Number(amount) } });
    return { amountMinor: Number(amount) };
  }

  return { summary, addMethod, revokeMethod, verifyMethod, confirmPayout };
}
export type Payouts = ReturnType<typeof createPayouts>;
