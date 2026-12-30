import { sql, type SQL } from "drizzle-orm";
import { AppError } from "@mushin/core";
import type { BrandProfile, CreatorDealReviews, OrderReview } from "@mushin/contracts";
import type { SystemTx } from "@mushin/db";
import { iso, isoNow, REVIEWABLE } from "./orders";

/**
 * Double-blind deal reviews (0165). Each side reviews once; the other side's review stays sealed until both sides have
 * reviewed or the window (review_window_days after completion) has passed. The rule is applied here, on every read,
 * and revealed_at is stamped the first time it holds (the database refuses an early stamp). Staff-hidden reviews are
 * never shown; flagged ones stay visible until staff decide.
 */
export type ReviewRow = {
  id: string; reviewer_role: "brand" | "creator"; rating: number; comment: string; reply: string | null; replied_at: string | null;
  status: "visible" | "flagged" | "hidden"; reveal_at: string; revealed_at: string | null; created_at: string;
};

export function isRevealed(r: Pick<ReviewRow, "status" | "reveal_at" | "revealed_at">, bothSubmitted: boolean, now: Date): boolean {
  if (r.status === "hidden") return false;
  return r.revealed_at !== null || bothSubmitted || now.getTime() >= new Date(r.reveal_at).getTime();
}

/** One review as `viewer` sees it, or null when staff hid it. A sealed review of the other side shows only when it opens. */
export function projectReview(r: ReviewRow, viewer: "brand" | "creator", bothSubmitted: boolean, now: Date): OrderReview | null {
  if (r.status === "hidden") return null;
  const mine = r.reviewer_role === viewer;
  if (isRevealed(r, bothSubmitted, now)) {
    return { state: "revealed", id: r.id, by: r.reviewer_role, mine, rating: r.rating, comment: r.comment, reply: r.reply, repliedAt: iso(r.replied_at), flagged: r.status === "flagged", at: isoNow(r.created_at) };
  }
  if (mine) return { state: "waiting_for_other_side", id: r.id, by: r.reviewer_role, mine: true, rating: r.rating, comment: r.comment, revealAt: isoNow(r.reveal_at), at: isoNow(r.created_at) };
  return { state: "pending_reveal", id: r.id, by: r.reviewer_role, mine: false, revealAt: isoNow(r.reveal_at) };
}

/** Rating summary: null average (never 0.0) with no reviews; distribution[0] is one star. */
export function summarise(ratings: number[]): { count: number; average: number | null; distribution: number[] } {
  const distribution = [0, 0, 0, 0, 0];
  for (const r of ratings) if (r >= 1 && r <= 5) distribution[r - 1] = (distribution[r - 1] ?? 0) + 1;
  const count = ratings.length;
  return { count, average: count ? Math.round((ratings.reduce((s, r) => s + r, 0) / count) * 10) / 10 : null, distribution };
}

/** Stamps revealed_at once wherever the reveal rule now holds, for the orders `scope` selects. */
export async function stampReveals(tx: SystemTx, scope: SQL, now: Date): Promise<void> {
  await tx.execute(sql`
    update escrow.order_reviews r set revealed_at = ${now.toISOString()}
    where r.revealed_at is null and r.order_id in (${scope})
      and (r.reveal_at <= ${now.toISOString()} or exists (select 1 from escrow.order_reviews x where x.order_id = r.order_id and x.reviewer_role <> r.reviewer_role))`);
}

export async function orderReviewRows(tx: SystemTx, orderId: string): Promise<ReviewRow[]> {
  return tx.execute<ReviewRow>(sql`
    select id, reviewer_role, rating, comment, reply, replied_at, status, reveal_at, revealed_at, created_at
    from escrow.order_reviews where order_id = ${orderId} order by created_at`);
}

/** The order's reviews for one side, after stamping any reveal that is due. */
export async function orderReviews(tx: SystemTx, orderId: string, viewer: "brand" | "creator", now: Date): Promise<{ reviews: OrderReview[]; revealAt: string | null }> {
  await stampReveals(tx, sql`select ${orderId}::uuid`, now);
  const rows = await orderReviewRows(tx, orderId);
  const both = new Set(rows.map((r) => r.reviewer_role)).size === 2;
  return {
    reviews: rows.map((r) => projectReview(r, viewer, both, now)).filter((r): r is OrderReview => r !== null),
    revealAt: rows[0] ? isoNow(rows[0].reveal_at) : null,
  };
}

type PublicRow = { rating: number; comment: string; reply: string | null; created_at: string };
const publicReview = (r: PublicRow) => ({ rating: r.rating, comment: r.comment, reply: r.reply, at: isoNow(r.created_at) });

/** Brands' revealed reviews of one creator (no brand name, no order details), newest first, paged. */
export async function creatorReviewSummary(tx: SystemTx, creatorId: string, now: Date, page = { limit: 20, offset: 0 }): Promise<CreatorDealReviews> {
  await stampReveals(tx, sql`select id from escrow.orders where creator_id = ${creatorId}`, now);
  const mine = sql`escrow.order_reviews r join escrow.orders o on o.id = r.order_id
    where o.creator_id = ${creatorId} and r.reviewer_role = 'brand' and r.status <> 'hidden' and r.revealed_at is not null`;
  const ratings = await tx.execute<{ rating: number }>(sql`select r.rating from ${mine}`);
  const rows = await tx.execute<PublicRow>(sql`select r.rating, r.comment, r.reply, r.created_at from ${mine} order by r.created_at desc limit ${page.limit} offset ${page.offset}`);
  const s = summarise(ratings.map((r) => r.rating));
  return { count: s.count, average: s.average, distribution: s.distribution, reviews: rows.map(publicReview) };
}

/**
 * A brand's public profile: only what is safe to show anyone the route admits. Never billing or Paddle data, emails,
 * bank references, credits or briefs. Reviews by a protected minor's profile are left out, and so is any workspace
 * without a MUSHIN order (unless it is the viewer's own), so the route cannot list workspaces.
 */
export async function brandProfile(tx: SystemTx, workspaceId: string, now: Date, ownWorkspace: boolean): Promise<BrandProfile> {
  const [who] = await tx.execute<{ name: string; member_since: number | null }>(sql`select name, member_since from escrow.brand_profile_identity(${workspaceId})`);
  const [orders] = await tx.execute<{ n: number }>(sql`select count(*)::int n from escrow.orders where brand_workspace_id = ${workspaceId} and status <> 'draft'`);
  if (!who || (!ownWorkspace && (orders?.n ?? 0) === 0)) throw new AppError("NOT_FOUND", "Brand not found");
  await stampReveals(tx, sql`select id from escrow.orders where brand_workspace_id = ${workspaceId}`, now);
  const mine = sql`escrow.order_reviews r join escrow.orders o on o.id = r.order_id join gcp.creators c on c.id = o.creator_id
    where o.brand_workspace_id = ${workspaceId} and r.reviewer_role = 'creator' and r.status <> 'hidden' and r.revealed_at is not null
      and not (c.is_minor and c.minor_override_by_staff_id is null)`;
  const ratings = await tx.execute<{ rating: number }>(sql`select r.rating from ${mine}`);
  const rows = await tx.execute<PublicRow>(sql`select r.rating, r.comment, r.reply, r.created_at from ${mine} order by r.created_at desc limit 20`);
  const [stats] = await tx.execute<{ completed: number; deposits: number; approval_hours: string | null }>(sql`
    select
      (select count(*)::int from escrow.orders where brand_workspace_id = ${workspaceId} and status in ${[...REVIEWABLE]}) completed,
      (select count(*)::int from escrow.deposit_submissions d join escrow.orders o on o.id = d.order_id where o.brand_workspace_id = ${workspaceId} and d.status = 'verified') deposits,
      (select round(avg(extract(epoch from (e.created_at - o.delivered_at)) / 3600)::numeric, 1)::text
         from escrow.orders o join escrow.order_events e on e.order_id = o.id and e.kind = 'completed'
         where o.brand_workspace_id = ${workspaceId} and o.delivered_at is not null and e.created_at >= o.delivered_at) approval_hours`);
  const s = summarise(ratings.map((r) => r.rating));
  return {
    workspaceId, name: who.name, city: null, country: null, paymentVerified: (stats?.deposits ?? 0) > 0, memberSince: who.member_since,
    averageRating: s.average, reviewCount: s.count, distribution: s.distribution,
    completedDeals: stats?.completed ?? 0, confirmedDeposits: stats?.deposits ?? 0,
    averageApprovalHours: stats?.approval_hours ? Number(stats.approval_hours) : null,
    reviews: rows.map(publicReview),
  };
}

/** The other party's rating for a deal header: brand reviews of the creator, or creator reviews of the brand (revealed only). */
export async function counterpartRating(tx: SystemTx, o: { creator_id: string; brand_workspace_id: string }, viewer: "brand" | "creator"): Promise<{ average: number | null; count: number }> {
  const rows = await tx.execute<{ rating: number }>(sql`
    select r.rating from escrow.order_reviews r join escrow.orders o on o.id = r.order_id join gcp.creators c on c.id = o.creator_id
    where ${viewer === "brand" ? sql`o.creator_id = ${o.creator_id} and r.reviewer_role = 'brand'` : sql`o.brand_workspace_id = ${o.brand_workspace_id} and r.reviewer_role = 'creator' and not (c.is_minor and c.minor_override_by_staff_id is null)`}
      and r.status <> 'hidden'
      and (r.revealed_at is not null or r.reveal_at <= now() or exists (select 1 from escrow.order_reviews x where x.order_id = r.order_id and x.reviewer_role <> r.reviewer_role))`);
  const s = summarise(rows.map((r) => r.rating));
  return { average: s.average, count: s.count };
}
