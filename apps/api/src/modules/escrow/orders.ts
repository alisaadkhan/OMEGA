import { sql } from "drizzle-orm";
import { AppError, type WorkspaceRole } from "@mushin/core";
import type { SystemTx } from "@mushin/db";
import type { Split } from "./money";
import type { OrderStatus } from "./order-state";

/**
 * Escrow orders (Stage 3): loading, who may act on an order, and the timeline. Every query runs as the API's system role
 * after these checks; brands and creators get no direct database access to escrow (0157 / 0159).
 */
export type Snapshot = {
  version: 1; title: string; brief: string; usageRights: string;
  milestones: { title: string; amountMinor: number; dueDate: string | null }[];
  policy: { commissionBps: number; taxBps: number; autoReleaseHours: number; clearanceWindowHours: number; refundPolicy: string };
  termsAcceptedAt: string; changeRequestId?: string;
};
export type OrderRow = {
  id: string; brand_workspace_id: string; creator_id: string; status: OrderStatus; gross_minor: string; commission_bps: number; tax_bps: number;
  commission_minor: string; tax_minor: string; net_minor: string; contract_snapshot: Snapshot; revisions_allowed: number; revisions_used: number;
  delivered_at: string | null; auto_complete_at: string | null; clearance_at: string | null; claim_expires_at: string | null;
  creator_accepted_at: string | null; parent_order_id: string | null; refund_requested_at: string | null; created_at: string; updated_at: string;
};
const COLUMNS = sql`o.id, o.brand_workspace_id, o.creator_id, o.status, o.gross_minor::text gross_minor, o.commission_bps, o.tax_bps, o.commission_minor::text commission_minor,
  o.tax_minor::text tax_minor, o.net_minor::text net_minor, o.contract_snapshot, o.revisions_allowed, o.revisions_used, o.delivered_at, o.auto_complete_at, o.clearance_at,
  o.claim_expires_at, o.creator_accepted_at, o.parent_order_id, o.refund_requested_at, o.created_at, o.updated_at`;

export const splitOf = (o: OrderRow): Split => ({ grossMinor: BigInt(o.gross_minor), commissionMinor: BigInt(o.commission_minor), taxMinor: BigInt(o.tax_minor), netMinor: BigInt(o.net_minor) });
export const iso = (v: string | Date | null | undefined): string | null => (v ? new Date(v).toISOString() : null);
export const isoNow = (v: string | Date) => new Date(v).toISOString();

/** The order, locked for the rest of the transaction when it is about to change (every step serialises on this lock). */
export async function loadOrder(tx: SystemTx, id: string, lock: boolean): Promise<OrderRow> {
  const [o] = await tx.execute<OrderRow>(sql`select ${COLUMNS} from escrow.orders o where o.id = ${id} ${lock ? sql`for update` : sql``}`);
  if (!o) throw new AppError("NOT_FOUND", "Order not found");
  return o;
}
export async function ordersWhere(tx: SystemTx, where: ReturnType<typeof sql>, limit = 100): Promise<OrderRow[]> {
  return tx.execute<OrderRow>(sql`select ${COLUMNS} from escrow.orders o where ${where} order by o.updated_at desc limit ${limit}`);
}

export async function setStatus(tx: SystemTx, id: string, status: OrderStatus, extra: ReturnType<typeof sql> = sql``): Promise<void> {
  await tx.execute(sql`update escrow.orders set status = ${status}${extra} where id = ${id}`);
}

export type Actor = "brand" | "creator" | "staff" | "system";
export async function addEvent(tx: SystemTx, e: { orderId: string; actor: Actor; actorId: string | null; kind: string; body?: string | null; detail?: Record<string, unknown> | null }): Promise<void> {
  await tx.execute(sql`insert into escrow.order_events (order_id, actor, actor_id, kind, body, detail)
    values (${e.orderId}, ${e.actor}, ${e.actorId}, ${e.kind}, ${e.body ?? null}, ${e.detail ? JSON.stringify(e.detail) : null}::jsonb)`);
}

export const balance = async (tx: SystemTx, orderId: string, account: string): Promise<bigint> => {
  const [r] = await tx.execute<{ b: string }>(sql`select escrow.balance(${orderId}::uuid, ${account})::text b`);
  return BigInt(r?.b ?? "0");
};

// ── Who is acting ───────────────────────────────────────────────────────────────────────────────────────────────────
export type BrandCtx = { userId: string; workspaceId: string; role: WorkspaceRole };
/** Masks contact details in brand or creator text and logs the attempt for staff (deals.ts, custom-offers.ts). */
export type Mask = (tx: SystemTx, o: { actor: "brand" | "creator"; userId: string; workspaceId: string | null; text: string; context: "order_message" | "order_review"; contextId: string | null }) => Promise<string>;
export type Viewer = { role: "brand"; brand: BrandCtx } | { role: "creator"; userId: string; accountId: string };

/** Money and contract steps are for workspace owners and admins; any member reads the order and writes messages. */
export function requireBrandManager(b: BrandCtx): void {
  if (b.role !== "owner" && b.role !== "admin") throw new AppError("FORBIDDEN", "Only the workspace owner or an admin can do this.", { reason: "role" });
}

/** The creators a signed-in user verifiably speaks for: an active creator account with a verified claim (owner or manager). */
export async function creatorsOf(tx: SystemTx, userId: string): Promise<{ accountId: string | null; creatorIds: string[]; ownerOf: string[] }> {
  const rows = await tx.execute<{ account_id: string; creator_id: string | null; relationship: string | null }>(sql`
    select a.id account_id, p.creator_id, k.relationship
    from creator.accounts a
    left join creator.claims k on k.account_id = a.id and k.state in ('verified_anchor', 'auto_verified_via_anchor')
    left join gcp.creator_profiles p on p.id = k.profile_id
    where a.user_id = ${userId} and a.status = 'active'`);
  const ids = rows.filter((r) => r.creator_id).map((r) => r.creator_id as string);
  return { accountId: rows[0]?.account_id ?? null, creatorIds: [...new Set(ids)], ownerOf: [...new Set(rows.filter((r) => r.relationship === "owner" && r.creator_id).map((r) => r.creator_id as string))] };
}

/** Has anyone verifiably claimed this creator (an active account with a verified claim on one of its profiles)? */
export async function isClaimed(tx: SystemTx, creatorId: string): Promise<boolean> {
  const [r] = await tx.execute<{ ok: boolean }>(sql`
    select exists (select 1 from creator.claims k join gcp.creator_profiles p on p.id = k.profile_id join creator.accounts a on a.id = k.account_id
      where p.creator_id = ${creatorId} and a.status = 'active' and k.state in ('verified_anchor', 'auto_verified_via_anchor')) ok`);
  return r?.ok ?? false;
}

/**
 * Every distinct active account that is the verified owner of one of this creator's profiles. Each profile has at most
 * one verified owner (claims_one_verified_owner), but a creator has several profiles, so two accounts are possible.
 */
export async function verifiedOwners(tx: SystemTx, creatorId: string): Promise<{ accountId: string; userId: string }[]> {
  const rows = await tx.execute<{ account_id: string; user_id: string }>(sql`
    select distinct a.id account_id, a.user_id from creator.claims k join gcp.creator_profiles p on p.id = k.profile_id join creator.accounts a on a.id = k.account_id
    where p.creator_id = ${creatorId} and a.status = 'active' and k.relationship = 'owner' and k.state in ('verified_anchor', 'auto_verified_via_anchor')`);
  return rows.map((r) => ({ accountId: r.account_id, userId: r.user_id }));
}

/**
 * The creator's one verified owner account: payouts go only there, and the database checks it again. Two or more is
 * ambiguous (security review of 9449390): null, so the money stays held until staff settle the claim.
 */
export async function verifiedOwnerAccount(tx: SystemTx, creatorId: string): Promise<{ accountId: string; userId: string } | null> {
  const owners = await verifiedOwners(tx, creatorId);
  return owners.length === 1 ? (owners[0] ?? null) : null;
}

/** The viewer's side of this order, or NOT_FOUND (never says an order exists to someone outside it). */
export async function viewerOf(tx: SystemTx, o: OrderRow, who: { brand: BrandCtx | null; userId: string }): Promise<Viewer> {
  if (who.brand && who.brand.workspaceId === o.brand_workspace_id) return { role: "brand", brand: who.brand };
  if (!who.brand) {
    const c = await creatorsOf(tx, who.userId);
    if (c.accountId && c.creatorIds.includes(o.creator_id) && o.status !== "draft") return { role: "creator", userId: who.userId, accountId: c.accountId };
  }
  throw new AppError("NOT_FOUND", "Order not found");
}

export const DISPUTABLE: readonly OrderStatus[] = ["funded", "in_progress", "delivered", "revision_requested"];
export const CHANGEABLE: readonly OrderStatus[] = ["funded", "in_progress", "delivered", "revision_requested"];
export const REVIEWABLE: readonly OrderStatus[] = ["completed", "completed_payout_on_hold", "clearing", "payout_queued", "paid"];

/** What the order is waiting for, in plain words for the person looking at it. */
export function waitingFor(o: Pick<OrderRow, "status" | "refund_requested_at" | "creator_accepted_at">, role: "brand" | "creator"): string {
  const mine = (brand: string, creator: string) => (role === "brand" ? brand : creator);
  switch (o.status) {
    case "draft": return "Draft";
    case "offer_sent": return mine("Waiting for the creator to accept, or fund now while they claim their profile", "Waiting for you to accept or decline");
    case "awaiting_deposit": return mine("Waiting for your deposit", "Waiting for the brand's deposit");
    case "funded_awaiting_claim": return mine("Funds held: waiting for the creator to claim their profile and accept", "Funds are held for you: accept to start");
    case "funded": return o.refund_requested_at ? "Refund requested: MUSHIN is returning the deposit" : mine("Funds secured: waiting for the creator to start", "Funds secured with MUSHIN: safe to start");
    case "in_progress": return mine("The creator is working on it", "Deliver when ready");
    case "delivered": return mine("Review the delivery: approve or ask for a revision", "Delivered: waiting for the brand's approval");
    case "revision_requested": return mine("Waiting for the revised delivery", "The brand asked for a revision");
    case "completed": case "clearing": return "Completed: payment is clearing";
    case "completed_payout_on_hold": return mine("Completed: payment is held until the creator's account is verified", "Completed: verify your account to be paid");
    case "payout_queued": return mine("Completed: the creator's payout is being sent", "Your payout is being sent");
    case "paid": return "Paid";
    case "disputed": return "In dispute: MUSHIN is reviewing it";
    case "expired_unclaimed": return "Expired unclaimed: the deposit is being returned";
    case "refunded": return "Refunded";
    case "cancelled": return "Cancelled";
  }
}
