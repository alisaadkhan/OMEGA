import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import { addCreator } from "../creators/test-fixtures";
import { splitGross, type Split } from "./money";
import { canMoveOrder, ORDER_STATUSES } from "./order-state";
import { deposit, entriesJson, payout, refund, release, type Posting } from "./postings";

// Migration 0157 (escrow foundation, overnight CP-5): the database enforces the money rules itself.
const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

/** Drizzle wraps database errors: the reason is in `cause`. */
async function reason(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "allowed";
  } catch (e) {
    return String((e as { cause?: { message?: string } }).cause?.message ?? (e as Error).message);
  }
}

async function order(gross = 2_500_000n, commissionBps = 1000, taxBps = 0): Promise<{ id: string; creatorId: string; split: Split }> {
  const { workspaceId } = await createTestWorkspace();
  const creatorId = await addCreator(db, { displayName: `Escrow Creator ${randomUUID().slice(0, 6)}`, profiles: [{ followers: 30_000, bio: "Food" }] });
  const split = splitGross(gross, commissionBps, taxBps);
  const [o] = await ownerQuery<{ id: string }>(`insert into escrow.orders (brand_workspace_id, creator_id, gross_minor, commission_bps, tax_bps, commission_minor, tax_minor, net_minor, contract_snapshot, revisions_allowed)
    values ('${workspaceId}', '${creatorId}', ${split.grossMinor}, ${commissionBps}, ${taxBps}, ${split.commissionMinor}, ${split.taxMinor}, ${split.netMinor}, '{"deliverables":["1 reel"]}', 1) returning id`);
  if (!o) throw new Error("no order");
  // 0159: an offer is sent only with milestones that add up to its amount.
  await ownerQuery(`insert into escrow.order_milestones (order_id, position, title, amount_minor) values ('${o.id}', 0, 'The work', ${split.grossMinor})`);
  return { id: o.id, creatorId, split };
}
const post = (orderId: string, p: Posting) =>
  db.withSystem((tx) => tx.execute<{ id: string }>(sql`select escrow.post(${orderId}::uuid, ${p.kind}, ${p.idempotencyKey}, ${p.externalRef}, ${entriesJson(p)}::jsonb) id`));
const move = (orderId: string, status: string, extra = "") => ownerQuery(`update escrow.orders set status = '${status}'${extra} where id = '${orderId}'`);
const balances = (orderId: string) =>
  ownerQuery<{ account: string; total: string }>(`select account, sum(delta_minor)::text total from escrow.ledger_entries where order_id = '${orderId}' group by account order by account`);
async function toFunded(o: { id: string; split: Split }) {
  await move(o.id, "offer_sent");
  await move(o.id, "awaiting_deposit");
  await post(o.id, deposit(o.id, o.split, `BANK-${o.id.slice(0, 8)}`, true));
  await move(o.id, "funded");
}

describe("escrow orders and ledger (0157)", () => {
  it("the database lifecycle matches order-state.ts for all 289 pairs", async () => {
    const list = ORDER_STATUSES.map((s) => `'${s}'`).join(",");
    const rows = await ownerQuery<{ a: string; b: string; ok: boolean }>(`select a, b, escrow.order_transition_allowed(a, b) ok from unnest(array[${list}]) a, unnest(array[${list}]) b`);
    expect(rows).toHaveLength(289);
    for (const r of rows) expect({ pair: `${r.a}→${r.b}`, ok: r.ok }).toEqual({ pair: `${r.a}→${r.b}`, ok: canMoveOrder(r.a as never, r.b as never) });
  });

  it("a full order (deposit → revision → release → payout) reconciles to exactly zero with commission and tax kept", async () => {
    const o = await order(2_500_000n, 1000, 100);
    await move(o.id, "offer_sent");
    await move(o.id, "awaiting_deposit");
    expect(await reason(move(o.id, "funded"))).toMatch(/full deposit/);
    await post(o.id, deposit(o.id, o.split, "BANK-REF-001", true));
    await move(o.id, "funded");
    await move(o.id, "in_progress");
    await move(o.id, "delivered");
    expect(await reason(move(o.id, "revision_requested"))).toMatch(/uses one revision/);
    await move(o.id, "revision_requested", ", revisions_used = 1");
    await move(o.id, "delivered");
    expect(await reason(move(o.id, "revision_requested", ", revisions_used = 2"))).toMatch(/check constraint|revisions_used/);
    await move(o.id, "completed");
    await post(o.id, release(o.id, o.split, true));
    await move(o.id, "clearing");
    await move(o.id, "payout_queued");
    expect(await reason(move(o.id, "paid"))).toMatch(/payout posted/);
    await post(o.id, payout(o.id, o.split.netMinor, "RAAST-778899"));
    await move(o.id, "paid");

    const [total] = await ownerQuery<{ s: string }>(`select sum(delta_minor)::text s from escrow.ledger_entries where order_id = '${o.id}'`);
    expect(total?.s).toBe("0");
    expect(await balances(o.id)).toEqual([
      { account: "brand_deposit", total: "-2500000" },
      { account: "creator_payable", total: "0" },
      { account: "escrow_hold", total: "0" },
      { account: "payout_disbursed", total: String(o.split.netMinor) },
      { account: "platform_commission", total: "250000" },
      { account: "tax_withheld", total: String(o.split.taxMinor) },
    ]);
  });

  it("refuses unbalanced, single-entry and fractional postings", async () => {
    const o = await order();
    const bad = (entries: string) => reason(db.withSystem((tx) => tx.execute(sql`select escrow.post(${o.id}::uuid, 'deposit', ${`bad:${randomUUID()}`}, ${`REF${randomUUID().replaceAll("-", "").toUpperCase()}`}, ${entries}::jsonb)`)));
    expect(await bad(`[{"account":"brand_deposit","delta":-100},{"account":"escrow_hold","delta":99}]`)).toMatch(/balance to zero/);
    expect(await bad(`[{"account":"escrow_hold","delta":100}]`)).toMatch(/at least two/);
    expect(await bad(`[{"account":"brand_deposit","delta":-100.5},{"account":"escrow_hold","delta":100.5}]`)).toMatch(/whole minor units/);
    expect(await bad(`[{"account":"brand_deposit","delta":-100},{"account":"wallet","delta":100}]`)).toMatch(/check constraint/);
  });

  it("is idempotent per key, uses each bank reference once, and never lets a hold go below zero", async () => {
    const o = await order();
    await toFunded(o);
    const d = deposit(o.id, o.split, `BANK-${o.id.slice(0, 8)}`, true);
    const [again] = await post(o.id, d);
    const [count] = await ownerQuery<{ n: number }>(`select count(*)::int n from escrow.ledger_postings where order_id = '${o.id}'`);
    expect(again?.id).toBeTruthy();
    expect(count?.n).toBe(1);
    expect(await reason(post(o.id, { ...d, kind: "refund" }))).toMatch(/idempotency key reused/);

    const other = await order();
    await move(other.id, "offer_sent");
    await move(other.id, "awaiting_deposit");
    expect(await reason(post(other.id, deposit(other.id, other.split, `BANK-${o.id.slice(0, 8)}`, true)))).toMatch(/duplicate key|ledger_postings_external_ref/);

    await move(o.id, "in_progress");
    await move(o.id, "delivered");
    await move(o.id, "completed");
    await post(o.id, release(o.id, o.split, true));
    expect(await reason(post(o.id, refund(o.id, o.split.grossMinor, "BANK-REFUND-9", "escrow_hold")))).toMatch(/below zero/);
    expect(await reason(post(o.id, { ...payout(o.id, o.split.netMinor, "RAAST-1"), idempotencyKey: `payout-twice:${o.id}`, entries: [{ account: "creator_payable", delta: -(o.split.netMinor * 2n) }, { account: "payout_disbursed", delta: o.split.netMinor * 2n }] }))).toMatch(/below zero/);
  });

  it("the ledger is append-only for everyone and is written only through escrow.post", async () => {
    const o = await order();
    await toFunded(o);
    expect(await reason(ownerQuery(`update escrow.ledger_entries set delta_minor = 1 where order_id = '${o.id}'`))).toMatch(/append-only/);
    expect(await reason(ownerQuery(`delete from escrow.ledger_entries where order_id = '${o.id}'`))).toMatch(/append-only/);
    expect(await reason(ownerQuery(`delete from escrow.ledger_postings where order_id = '${o.id}'`))).toMatch(/append-only/);
    const [p] = await ownerQuery<{ id: string }>(`select id from escrow.ledger_postings where order_id = '${o.id}'`);
    expect(await reason(db.withSystem((tx) => tx.execute(sql`insert into escrow.ledger_entries (posting_id, order_id, account, delta_minor) values (${p?.id}::uuid, ${o.id}::uuid, 'escrow_hold', 5)`)))).toMatch(/permission denied/);
  });

  it("an order's parties, amounts and contract never change, and orders are never deleted", async () => {
    const o = await order();
    expect(await reason(ownerQuery(`update escrow.orders set gross_minor = 1, net_minor = 1, commission_minor = 0 where id = '${o.id}'`))).toMatch(/never change/);
    expect(await reason(ownerQuery(`update escrow.orders set contract_snapshot = '{}' where id = '${o.id}'`))).toMatch(/never change/);
    expect(await reason(ownerQuery(`update escrow.orders set revisions_used = 1 where id = '${o.id}'`))).toMatch(/only by a revision request/);
    expect(await reason(move(o.id, "paid"))).toMatch(/cannot become/);
    expect(await reason(ownerQuery(`delete from escrow.orders where id = '${o.id}'`))).toMatch(/append-only/);
    expect(await reason(ownerQuery(`insert into escrow.orders (brand_workspace_id, creator_id, gross_minor, commission_bps, tax_bps, commission_minor, tax_minor, net_minor, contract_snapshot, status)
      select brand_workspace_id, creator_id, 100, 0, 0, 0, 0, 100, '{}', 'funded' from escrow.orders where id = '${o.id}'`))).toMatch(/starts as a draft/);
    expect(await reason(ownerQuery(`insert into escrow.orders (brand_workspace_id, creator_id, gross_minor, commission_bps, tax_bps, commission_minor, tax_minor, net_minor, contract_snapshot)
      select brand_workspace_id, creator_id, 100, 0, 0, 0, 0, 99, '{}' from escrow.orders where id = '${o.id}'`))).toMatch(/check constraint/);
  });
});

describe("payouts (0157): only the verified owner, a verified method, after the cooldown", () => {
  it("refuses every unsafe payout and allows the safe one", async () => {
    const o = await order(1_000_000n, 1000, 0);
    await toFunded(o);
    for (const s of ["in_progress", "delivered", "completed"]) await move(o.id, s);
    await post(o.id, release(o.id, o.split, true));

    const { userId } = await createTestWorkspace();
    const [acct] = await ownerQuery<{ id: string }>(`insert into creator.accounts (user_id) values ('${userId}') returning id`);
    const [profile] = await ownerQuery<{ id: string }>(`select id from gcp.creator_profiles where creator_id = '${o.creatorId}' limit 1`);
    const [claim] = await ownerQuery<{ id: string }>(`insert into creator.claims (account_id, profile_id) values ('${acct?.id}', '${profile?.id}') returning id`);
    const [staff] = await ownerQuery<{ id: string }>(`insert into staff.staff_users (email, name, password_hash, totp_secret_encrypted, role) values ('payout-${randomUUID().slice(0, 6)}@mushin.pk', 'Payout Staff', 'x', 'x', 'admin') returning id`);

    // The caller asks for no cooldown; the database applies the policy's 72 hours anyway.
    const [m] = await ownerQuery<{ id: string; hours: number }>(`insert into escrow.payout_methods (creator_account_id, rail, account_identifier_enc, identifier_last4, account_title, cooldown_until)
      values ('${acct?.id}', 'raast', decode(repeat('ab', 32), 'hex'), '4567', 'Ali Khan', now() - interval '1 day') returning id, round(extract(epoch from cooldown_until - now()) / 3600)::int hours`);
    expect(m?.hours).toBe(72);
    const queue = () => ownerQuery(`insert into escrow.payouts (order_id, payout_method_id, amount_minor) values ('${o.id}', '${m?.id}', ${o.split.netMinor})`);

    expect(await reason(queue())).toMatch(/not verified/);
    await ownerQuery(`update escrow.payout_methods set verified_at = now(), verified_by_staff_id = '${staff?.id}' where id = '${m?.id}'`);
    expect(await reason(queue())).toMatch(/cooldown/);
    expect(await reason(ownerQuery(`update escrow.payout_methods set cooldown_until = now() where id = '${m?.id}'`))).toMatch(/cannot be shortened/);
    expect(await reason(ownerQuery(`update escrow.payout_methods set identifier_last4 = '9999' where id = '${m?.id}'`))).toMatch(/never changes/);

    // Simulate the 72 hours passing (owner DDL on the disposable test database only).
    await ownerQuery(`alter table escrow.payout_methods disable trigger payout_methods_guard`);
    await ownerQuery(`update escrow.payout_methods set cooldown_until = now() - interval '1 minute' where id = '${m?.id}'`);
    await ownerQuery(`alter table escrow.payout_methods enable trigger payout_methods_guard`);

    expect(await reason(queue())).toMatch(/verified owner/);
    await ownerQuery(`insert into creator.verification_proofs (claim_id, method) values ('${claim?.id}', 'tier3c_bio_code')`);
    await ownerQuery(`update creator.claims set state = 'verified_anchor', method = 'tier3c_bio_code' where id = '${claim?.id}'`);
    expect(await reason(ownerQuery(`insert into escrow.payouts (order_id, payout_method_id, amount_minor) values ('${o.id}', '${m?.id}', 1)`))).toMatch(/owes the creator/);
    expect(await reason(queue())).toBe("allowed");
    expect(await reason(ownerQuery(`update escrow.payouts set status = 'sent' where order_id = '${o.id}'`))).toMatch(/check constraint/);
    expect(await reason(ownerQuery(`update escrow.payouts set status = 'sent', transfer_reference = 'RAAST-55', confirmed_by_staff_id = '${staff?.id}' where order_id = '${o.id}'`))).toBe("allowed");
  });

  it("the signed-in app role cannot read any escrow table yet", async () => {
    const o = await order();
    const { userId } = await createTestWorkspace();
    for (const t of ["orders", "ledger_entries", "ledger_postings", "payout_methods", "payouts", "policy_settings"]) {
      expect(await reason(db.withUser(userId, (tx) => tx.execute(sql.raw(`select * from escrow.${t}`))))).toMatch(/permission denied/);
    }
    expect(o.id).toBeTruthy();
  });

  it("the policy row is seeded with the spec's defaults and no commission until the owner sets one", async () => {
    const [p] = await ownerQuery<Record<string, unknown>>(`select creator_commission_bps, tax_withholding_bps, auto_release_hours, unclaimed_expiry_days, payout_method_cooldown_hours, pilot_payment_mode from escrow.policy_settings`);
    expect(p).toEqual({ creator_commission_bps: null, tax_withholding_bps: 0, auto_release_hours: 72, unclaimed_expiry_days: 14, payout_method_cooldown_hours: 72, pilot_payment_mode: "manual_verified" });
    expect(await reason(ownerQuery(`update escrow.policy_settings set auto_release_hours = 24`))).toMatch(/check constraint/);
    expect(await reason(ownerQuery(`insert into escrow.policy_settings (id) values (2)`))).toMatch(/check constraint/);
  });
});
