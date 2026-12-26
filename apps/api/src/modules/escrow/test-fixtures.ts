import { randomUUID } from "node:crypto";
import type { Db } from "@mushin/db";
import { createTestWorkspace, ownerQuery } from "@mushin/db/testing";
import { maskOrderText } from "../creator-portal/index";
import { addCreator, TEST_KEY } from "../creators/test-fixtures";
import { createStaffModule, createStaffTokens } from "../staff/index";
import { createDeals, type Who } from "./deals";
import { createEscrowJobs } from "./jobs";
import type { BrandCtx } from "./orders";
import { createPayouts } from "./payouts";
import { confirmPolicy } from "./policy";
import * as staff from "./staff-service";

/** Stage 3 test helpers: a movable clock, the escrow services, a brand, a verified or unclaimed creator, live money. */
export const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");

export function escrowHarness(db: Db) {
  let t = new Date();
  const clock = () => t;
  const later = (hours: number) => {
    t = new Date(t.getTime() + hours * 3_600_000);
  };
  const deals = createDeals({ db, clock, mask: maskOrderText, visibleToBrand: async () => true });
  const payouts = createPayouts({ db, encryptionKey: TEST_KEY, clock });
  const jobs = createEscrowJobs({ db, clock });
  const tokens = createStaffTokens("s".repeat(48));
  const staffModule = createStaffModule({ db, tokens, encryptionKey: TEST_KEY });

  async function staffer(role: "support" | "admin" | "super_admin" = "super_admin"): Promise<string> {
    return (await staffModule.createStaffAccount({ email: `${role}-${randomUUID().slice(0, 6)}@mushin.pk`, name: role, role })).id;
  }

  /** The founder confirms the numbers, then live money is switched on in the disposable test database only. */
  async function liveMoney(staffId: string, commissionBps = 1000, taxBps = 0): Promise<void> {
    await ownerQuery(`update escrow.policy_settings set creator_commission_bps = ${commissionBps}, tax_withholding_bps = ${taxBps}`);
    await db.withSystem((tx) => confirmPolicy(tx, staffId));
    await ownerQuery(`update escrow.policy_settings set live_money_enabled = true`);
  }

  async function brand(): Promise<{ b: BrandCtx; who: Who }> {
    const ws = await createTestWorkspace();
    const b: BrandCtx = { userId: ws.userId, workspaceId: ws.workspaceId, role: "owner" };
    return { b, who: { brand: b, userId: ws.userId } };
  }

  async function unclaimedCreator(profiles = 1): Promise<string> {
    return addCreator(db, { displayName: `Deal Creator ${randomUUID().slice(0, 6)}`, profiles: Array.from({ length: profiles }, () => ({ followers: 40_000, bio: "Food" })) });
  }

  /** A creator whose owner verified by the contacted email (proof receipt first, as the database requires). */
  async function verifiedCreator(creatorId?: string, profileIndex = 0) {
    const id = creatorId ?? (await unclaimedCreator());
    const [p] = await ownerQuery<{ id: string }>(`select id from gcp.creator_profiles where creator_id = '${id}' order by created_at, id offset ${profileIndex} limit 1`);
    const { userId, workspaceId } = await createTestWorkspace();
    const [a] = await ownerQuery<{ id: string }>(`insert into creator.accounts (user_id, agreement_version, agreement_accepted_at) values ('${userId}', 'creator-2026-12-26-draft', now()) returning id`);
    const [k] = await ownerQuery<{ id: string }>(`insert into creator.claims (account_id, profile_id) values ('${a?.id}', '${p?.id}') returning id`);
    await ownerQuery(`insert into creator.verification_proofs (claim_id, method) values ('${k?.id}', 'tier1_email');
      update creator.claims set state = 'verified_anchor', method = 'tier1_email' where id = '${k?.id}'`);
    const email = `${userId}@test.mushin.pk`;
    return { creatorId: id, userId, workspaceId, email, accountId: a?.id ?? "", who: { brand: null, userId } as Who, identity: { userId, email, signedInAt: Math.floor(t.getTime() / 1000) } };
  }

  const offer = (creatorId: string, amounts: number[] = [1_500_000, 1_000_000]) => ({
    creatorId, title: "Launch reel", brief: "One reel and three stories for the product launch.", usageRights: "Organic use for 6 months", revisionsAllowed: 1,
    milestones: amounts.map((a, i) => ({ title: `Part ${i + 1}`, amountMinor: a, dueDate: null })), acceptTerms: true as const,
  });

  const status = async (orderId: string) => (await ownerQuery<{ status: string }>(`select status from escrow.orders where id = '${orderId}'`))[0]?.status;
  const balances = async (orderId: string) =>
    Object.fromEntries((await ownerQuery<{ account: string; total: string }>(`select account, sum(delta_minor)::text total from escrow.ledger_entries where order_id = '${orderId}' group by account`)).map((r) => [r.account, Number(r.total)]));
  const reconcile = () => db.withSystem((tx) => staff.reconcile(tx, t));

  /** Brand sends the receipt; staff match it on the statement. */
  async function fund(brandWho: Who, orderId: string, staffId: string, ref = `IBFT-${orderId.slice(0, 8)}`) {
    await deals.submitDeposit(brandWho, orderId, { transferReference: ref, bytes: PNG, type: "image/png" });
    const [s] = await ownerQuery<{ id: string }>(`select id from escrow.deposit_submissions where order_id = '${orderId}' and status = 'submitted'`);
    await db.withSystem((tx) => staff.decideDeposit(tx, s?.id ?? "", "verify", "Matched on the bank statement", staffId, t));
    return s?.id ?? "";
  }

  async function deliverAll(creatorWho: Who, orderId: string) {
    const ms = await ownerQuery<{ id: string }>(`select id from escrow.order_milestones where order_id = '${orderId}' and status = 'open' order by position`);
    for (const m of ms) await deals.deliver(creatorWho, orderId, { milestoneId: m.id, note: "Delivered: drafts attached.", links: ["https://drive.example.com/reel-v1"] });
  }

  /** A verified creator's order, funded and delivered (the auto-release timer is running). */
  async function deliveredOrder(staffId: string, amounts?: number[]) {
    const br = await brand();
    const c = await verifiedCreator();
    const id = await deals.createOffer(br.b, offer(c.creatorId, amounts));
    await deals.accept(c.who, id);
    await fund(br.who, id, staffId);
    await deals.start(c.who, id);
    await deliverAll(c.who, id);
    return { id, br, c };
  }

  /** Passes a payout method's cooldown (owner DDL on the disposable test database only, as in the 0157 tests). */
  async function passCooldown(accountId: string) {
    await ownerQuery(`alter table escrow.payout_methods disable trigger payout_methods_guard`);
    await ownerQuery(`update escrow.payout_methods set cooldown_until = now() - interval '1 minute' where creator_account_id = '${accountId}' and revoked_at is null`);
    await ownerQuery(`alter table escrow.payout_methods enable trigger payout_methods_guard`);
  }

  /** The creator just signed in, by the harness clock (changing a payout method needs a sign-in in the last 15 minutes). */
  const signedInNow = <T extends { signedInAt?: number | undefined }>(id: T): T => ({ ...id, signedInAt: Math.floor(t.getTime() / 1000) });
  return { clock, later, signedInNow, deals, payouts, jobs, tokens, staffModule, staffer, liveMoney, brand, unclaimedCreator, verifiedCreator, offer, status, balances, reconcile, fund, deliverAll, deliveredOrder, passCooldown };
}

/** The AppError reason (details.reason), or "ok". */
export async function reasonOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    const d = (e as { details?: { reason?: string }; code?: string; cause?: { message?: string } });
    // A database error (a five-character SQLSTATE) reads as its message, which names the constraint.
    const code = d.code && !/^[0-9A-Z]{5}$/.test(d.code) ? d.code : undefined;
    return d.details?.reason ?? code ?? String(d.cause?.message ?? (e as Error).message);
  }
}
