import { sql } from "drizzle-orm";
import { AppError } from "@mushin/core";
import { TRANSFER_REFERENCE, type changeRequestSchema, type createOfferSchema, type CreatorDealReviews, type deliverSchema, type disputeOpenSchema } from "@mushin/contracts";
import type { Db, SystemTx } from "@mushin/db";
import type { z } from "zod";
import { splitGross } from "./money";
import { normalizeReference } from "./postings";
import {
  addEvent, CHANGEABLE, creatorsOf, DISPUTABLE, isClaimed, loadOrder, REVIEWABLE, requireBrandManager, setStatus, viewerOf,
  type BrandCtx, type Mask, type OrderRow, type Snapshot, type Viewer,
} from "./orders";
import { maskOrderLinks } from "../creator-portal/index";
import { readPolicy, requireLiveMoney } from "./policy";
import { completeOrder, resolveClaimHold } from "./settle";
import { createCustomOffers } from "./custom-offers";
import { brandProfile, creatorReviewSummary, stampReveals } from "./reviews";

/**
 * Brand and creator steps on an order (Stage 3, spec D.3). Each step locks the order row first, so two people (or a
 * person and the timer job) acting at once are serialised and the second sees the first's result. Free text the other
 * side reads (messages, deliveries, change requests, disputes, reviews) has contact details hidden and the attempt
 * logged for staff (2026-12-14 Terms, the same review queue as Stage 2).
 */
export type DealDeps = {
  db: Db;
  mask: Mask;
  clock?: () => Date;
  /** The brand may see this creator (search visibility and the country lock), checked in the brand's own tenant. */
  visibleToBrand: (b: BrandCtx, creatorId: string) => Promise<boolean>;
};
export type Who = { brand: BrandCtx | null; userId: string };

export function createDeals(d: DealDeps) {
  const now = () => (d.clock ?? (() => new Date()))();

  /** One step on one order: lock, find the viewer's side, run it. */
  async function step<T>(who: Who, orderId: string, fn: (tx: SystemTx, o: OrderRow, v: Viewer) => Promise<T>): Promise<T> {
    return d.db.withSystem(async (tx) => {
      const o = await loadOrder(tx, orderId, true);
      return fn(tx, o, await viewerOf(tx, o, who));
    });
  }
  const conflict = (message: string, reason = "status") => new AppError("CONFLICT", message, { reason });
  const brandOnly = (v: Viewer, manager = true): BrandCtx => {
    if (v.role !== "brand") throw new AppError("FORBIDDEN", "Only the brand can do this.", { reason: "side" });
    if (manager) requireBrandManager(v.brand);
    return v.brand;
  };
  const creatorOnly = (v: Viewer) => {
    if (v.role !== "creator") throw new AppError("FORBIDDEN", "Only the creator can do this.", { reason: "side" });
    return v;
  };
  const actorOf = (v: Viewer) => (v.role === "brand" ? { actor: "brand" as const, actorId: v.brand.userId, workspaceId: v.brand.workspaceId } : { actor: "creator" as const, actorId: v.userId, workspaceId: null });
  const masked = (tx: SystemTx, v: Viewer, o: Pick<OrderRow, "id"> | null, text: string, context: "order_message" | "order_review" = "order_message") => {
    const a = actorOf(v);
    return d.mask(tx, { actor: a.actor, userId: a.actorId, workspaceId: a.workspaceId, text, context, contextId: o?.id ?? null });
  };
  const textArray = (xs: string[]) => (xs.length ? sql`array[${sql.join(xs.map((x) => sql`${x}`), sql`, `)}]::text[]` : sql`'{}'::text[]`);

  /** A funded offer to a creator: commission and tax from the policy, frozen in the contract. Sent at once. */
  async function createOffer(b: BrandCtx, input: z.output<typeof createOfferSchema>): Promise<string> {
    requireBrandManager(b);
    if (!(await d.visibleToBrand(b, input.creatorId))) throw new AppError("NOT_FOUND", "Creator not found");
    return d.db.withSystem((tx) => createOfferIn(tx, b, input));
  }
  /** The offer itself, inside the caller's transaction (also used when a brand accepts a creator's custom offer). */
  async function createOfferIn(tx: SystemTx, b: BrandCtx, input: z.output<typeof createOfferSchema>): Promise<string> {
    const p = await requireLiveMoney(tx);
    if (p.creator_commission_bps === null) throw conflict("Funded orders open once the commission is set.", "commission_unset");
    const [c] = await tx.execute<{ protected_minor: boolean }>(sql`select (is_minor and minor_override_by_staff_id is null) protected_minor from gcp.creators where id = ${input.creatorId}`);
    if (!c) throw new AppError("NOT_FOUND", "Creator not found");
    if (c.protected_minor) throw new AppError("FORBIDDEN", "This creator's profile is protected: orders are closed.", { reason: "protected_minor" });
    if ((await creatorsOf(tx, b.userId)).creatorIds.includes(input.creatorId)) throw new AppError("FORBIDDEN", "You cannot order from a creator profile you manage.", { reason: "self_dealing" });
    const gross = input.milestones.reduce((s, m) => s + BigInt(m.amountMinor), 0n);
    const split = splitGross(gross, p.creator_commission_bps, p.tax_withholding_bps);
    // Every text the creator reads goes through the masker, not only the brief (security review of 9449390).
    const say = (text: string) => masked(tx, { role: "brand", brand: b }, null, text);
    const milestones: Snapshot["milestones"] = [];
    for (const m of input.milestones) milestones.push({ title: await say(m.title), amountMinor: m.amountMinor, dueDate: m.dueDate });
    const snapshot: Snapshot = {
      version: 1, title: await say(input.title), brief: await say(input.brief), usageRights: await say(input.usageRights),
      milestones,
      policy: { commissionBps: p.creator_commission_bps, taxBps: p.tax_withholding_bps, autoReleaseHours: p.auto_release_hours, clearanceWindowHours: p.clearance_window_hours, refundPolicy: p.refund_policy },
      termsAcceptedAt: now().toISOString(),
    };
    return insertOrder(tx, b.workspaceId, input.creatorId, split, snapshot, input.revisionsAllowed, null, b.userId);
  }

  async function insertOrder(tx: SystemTx, workspaceId: string, creatorId: string, split: ReturnType<typeof splitGross>, s: Snapshot, revisions: number, parentId: string | null, userId: string, actor: "brand" | "creator" = "brand"): Promise<string> {
    const [o] = await tx.execute<{ id: string }>(sql`
      insert into escrow.orders (brand_workspace_id, creator_id, gross_minor, commission_bps, tax_bps, commission_minor, tax_minor, net_minor, contract_snapshot, revisions_allowed, parent_order_id)
      values (${workspaceId}, ${creatorId}, ${split.grossMinor}, ${s.policy.commissionBps}, ${s.policy.taxBps}, ${split.commissionMinor}, ${split.taxMinor}, ${split.netMinor},
        ${JSON.stringify(s)}::jsonb, ${revisions}, ${parentId}) returning id`);
    if (!o) throw new AppError("INTERNAL", "The order was not saved");
    for (const [i, m] of s.milestones.entries()) {
      await tx.execute(sql`insert into escrow.order_milestones (order_id, position, title, amount_minor, due_at) values (${o.id}, ${i}, ${m.title}, ${m.amountMinor}, ${m.dueDate ? `${m.dueDate}T23:59:59Z` : null})`);
    }
    await setStatus(tx, o.id, "offer_sent");
    await addEvent(tx, { orderId: o.id, actor, actorId: userId, kind: parentId ? "change_order_created" : "offer_sent", detail: parentId ? { parentOrderId: parentId } : null });
    return o.id;
  }

  // ── Brand steps ─────────────────────────────────────────────────────────────────────────────────────────────────
  /** An unclaimed creator cannot accept yet: the brand may fund first; the deposit is then held for the creator's claim. */
  const fundNow = (who: Who, id: string) => step(who, id, async (tx, o, v) => {
    const b = brandOnly(v);
    await requireLiveMoney(tx);
    if (o.status !== "offer_sent") throw conflict("Only a sent offer can be funded now.");
    if (await isClaimed(tx, o.creator_id)) throw conflict("This creator has a verified account: wait for them to accept.", "claimed");
    await setStatus(tx, o.id, "awaiting_deposit");
    await addEvent(tx, { orderId: o.id, actor: "brand", actorId: b.userId, kind: "funding_started" });
  });

  /** The brand's transfer reference and receipt photo, for staff to match on the statement. One waits at a time. */
  const submitDeposit = (who: Who, id: string, r: { transferReference: string; bytes: Buffer; type: string }) => step(who, id, async (tx, o, v) => {
    const b = brandOnly(v);
    await requireLiveMoney(tx);
    if (o.status !== "awaiting_deposit") throw conflict("This order is not waiting for a deposit.");
    // Compared in one normal form (security review of 9449390); the unique index deposits_reference_once settles a race.
    const norm = TRANSFER_REFERENCE.test(r.transferReference.trim()) ? normalizeReference(r.transferReference) : "";
    if (norm.length < 3) throw new AppError("VALIDATION_FAILED", "Enter the bank's transfer reference as printed: at least 3 letters or digits, and only . _ / # : - between them.", { reason: "reference" });
    const [used] = await tx.execute(sql`select 1 from escrow.deposit_submissions where escrow.normalized_reference(transfer_reference) = ${norm} and status <> 'rejected' limit 1`);
    if (used) throw conflict("This transfer reference was already sent for a payment.", "reference_used");
    try {
      await tx.execute(sql`insert into escrow.deposit_submissions (order_id, submitted_by_user_id, transfer_reference, amount_minor, receipt, receipt_type)
        values (${o.id}, ${b.userId}, ${r.transferReference}, ${o.gross_minor}::bigint, ${r.bytes}, ${r.type})`);
    } catch (err) {
      const pg = (err as { cause?: { code?: string; constraint_name?: string } }).cause;
      if (pg?.code === "23505" && pg.constraint_name === "deposits_reference_once") throw conflict("This transfer reference was already sent for a payment.", "reference_used");
      if (pg?.code === "23505") throw conflict("A deposit receipt is already waiting for review.", "deposit_pending");
      throw err;
    }
    await addEvent(tx, { orderId: o.id, actor: "brand", actorId: b.userId, kind: "deposit_submitted" });
  });

  const cancel = (who: Who, id: string) => step(who, id, async (tx, o, v) => {
    const b = brandOnly(v);
    if (!["draft", "offer_sent", "awaiting_deposit"].includes(o.status)) throw conflict("A funded order is refunded, not cancelled.");
    const [waiting] = await tx.execute(sql`select 1 from escrow.deposit_submissions where order_id = ${o.id} and status = 'submitted'`);
    if (waiting) throw conflict("A deposit receipt is being checked. Wait for the result before cancelling.", "deposit_pending");
    await setStatus(tx, o.id, "cancelled");
    await addEvent(tx, { orderId: o.id, actor: "brand", actorId: b.userId, kind: "cancelled" });
  });

  /** Refund policy full_refund_before_start: a funded order the creator has not started goes back in full (staff send it). */
  const requestRefund = (who: Who, id: string) => step(who, id, async (tx, o, v) => {
    const b = brandOnly(v);
    if (o.status !== "funded") throw conflict("A refund can be asked for only before the creator starts.");
    if (o.refund_requested_at) throw conflict("A refund was already requested.", "already");
    await tx.execute(sql`update escrow.orders set refund_requested_at = ${now().toISOString()} where id = ${o.id}`);
    await addEvent(tx, { orderId: o.id, actor: "brand", actorId: b.userId, kind: "refund_requested" });
  });

  const approve = (who: Who, id: string) => step(who, id, async (tx, o, v) => {
    const b = brandOnly(v);
    if (o.status !== "delivered") throw conflict("Only a delivered order can be approved.");
    await completeOrder(tx, o, { actor: "brand", actorId: b.userId }, now());
  });

  /** A revision pauses the auto-release timer and uses one of the contract's revisions. */
  const requestRevision = (who: Who, id: string, note: string) => step(who, id, async (tx, o, v) => {
    const b = brandOnly(v);
    if (o.status !== "delivered") throw conflict("Only a delivered order can go back for a revision.");
    if (o.revisions_used >= o.revisions_allowed) throw conflict("All the revisions in the contract are used. Approve it or open a dispute.", "no_revisions");
    await setStatus(tx, o.id, "revision_requested", sql`, revisions_used = revisions_used + 1, auto_complete_at = null`);
    await tx.execute(sql`update escrow.order_milestones set status = 'open' where order_id = ${o.id} and status = 'delivered'`);
    await addEvent(tx, { orderId: o.id, actor: "brand", actorId: b.userId, kind: "revision_requested", body: await masked(tx, v, o, note) });
  });

  // ── Creator steps ───────────────────────────────────────────────────────────────────────────────────────────────
  const accept = (who: Who, id: string) => step(who, id, async (tx, o, v) => {
    const c = creatorOnly(v);
    if (o.status === "offer_sent") {
      await setStatus(tx, o.id, "awaiting_deposit", sql`, creator_accepted_at = ${now().toISOString()}`);
    } else if (o.status === "funded_awaiting_claim") {
      await resolveClaimHold(tx, o, now(), true);
    } else throw conflict("This offer is no longer open.");
    await addEvent(tx, { orderId: o.id, actor: "creator", actorId: c.userId, kind: "accepted" });
  });

  /** Declining a sent offer cancels it; declining funds already held sends them back to the brand in full. */
  const decline = (who: Who, id: string, reason: string) => step(who, id, async (tx, o, v) => {
    const c = creatorOnly(v);
    const body = await masked(tx, v, o, reason);
    if (o.status === "offer_sent") await setStatus(tx, o.id, "cancelled");
    else if (o.status === "funded_awaiting_claim") {
      await resolveClaimHold(tx, o, now(), false);
      await tx.execute(sql`update escrow.orders set refund_requested_at = ${now().toISOString()} where id = ${o.id}`);
    } else throw conflict("This offer is no longer open.");
    await addEvent(tx, { orderId: o.id, actor: "creator", actorId: c.userId, kind: "declined", body });
  });

  const start = (who: Who, id: string) => step(who, id, async (tx, o, v) => {
    const c = creatorOnly(v);
    if (o.status !== "funded") throw conflict("Work starts once the order is funded.");
    if (o.refund_requested_at) throw conflict("The brand asked for a refund before you started.", "refund_requested");
    await setStatus(tx, o.id, "in_progress");
    await addEvent(tx, { orderId: o.id, actor: "creator", actorId: c.userId, kind: "started" });
  });

  /** A delivery marks its milestone (or every open one) delivered; once all are, the order is delivered and the timer starts. */
  const deliver = (who: Who, id: string, input: z.output<typeof deliverSchema>) => step(who, id, async (tx, o, v) => {
    const c = creatorOnly(v);
    if (o.status !== "in_progress" && o.status !== "revision_requested") throw conflict("Deliver after starting the work, or after a revision request.");
    if (input.milestoneId) {
      const [m] = await tx.execute(sql`select 1 from escrow.order_milestones where id = ${input.milestoneId} and order_id = ${o.id} and status = 'open'`);
      if (!m) throw conflict("That milestone is not open.", "milestone");
    }
    // Links too (security review of 9449390): a contact or payment link is dropped, logged, and noted where it was.
    const a = actorOf(v);
    const links = await maskOrderLinks(tx, { actor: a.actor, userId: a.actorId, workspaceId: a.workspaceId, links: input.links, contextId: o.id });
    const note = [await masked(tx, v, o, input.note), ...links.hidden.map((k) => `[${k.replace("_", " ")} hidden]`)].filter(Boolean).join(" ");
    await tx.execute(sql`insert into escrow.order_deliverables (order_id, milestone_id, submitted_by_user_id, note, links, revision_round)
      values (${o.id}, ${input.milestoneId}, ${c.userId}, ${note}, ${textArray(links.links)}, ${o.revisions_used})`);
    await tx.execute(sql`update escrow.order_milestones set status = 'delivered' where order_id = ${o.id} and status = 'open' and (${input.milestoneId}::uuid is null or id = ${input.milestoneId}::uuid)`);
    const [left] = await tx.execute<{ n: number }>(sql`select count(*)::int n from escrow.order_milestones where order_id = ${o.id} and status = 'open'`);
    await addEvent(tx, { orderId: o.id, actor: "creator", actorId: c.userId, kind: "delivered_part" });
    if ((left?.n ?? 0) === 0) {
      const p = await readPolicy(tx);
      const t = now();
      await setStatus(tx, o.id, "delivered", sql`, delivered_at = ${t.toISOString()}, auto_complete_at = ${new Date(t.getTime() + p.auto_release_hours * 3_600_000).toISOString()}`);
      await addEvent(tx, { orderId: o.id, actor: "system", actorId: null, kind: "notice_delivered", body: `Delivered. It is approved automatically after ${p.auto_release_hours} hours unless the brand asks for a revision or opens a dispute.` });
    }
  });

  // ── Either side ─────────────────────────────────────────────────────────────────────────────────────────────────
  const message = (who: Who, id: string, body: string) => step(who, id, async (tx, o, v) => {
    if (o.status === "cancelled") throw conflict("This order is closed.");
    const a = actorOf(v);
    await addEvent(tx, { orderId: o.id, actor: a.actor, actorId: a.actorId, kind: "message", body: await masked(tx, v, o, body) });
  });

  /** Either side freezes the timers and the payout; staff decide (full release, full refund or a split). */
  const dispute = (who: Who, id: string, input: z.output<typeof disputeOpenSchema>) => step(who, id, async (tx, o, v) => {
    if (v.role === "brand") requireBrandManager(v.brand);
    if (!DISPUTABLE.includes(o.status)) throw conflict("A dispute can be opened while the order is funded and not yet completed.");
    const a = actorOf(v);
    await tx.execute(sql`insert into escrow.order_disputes (order_id, opened_by_role, opened_by_user_id, reason, details, order_status_before)
      values (${o.id}, ${a.actor}, ${a.actorId}, ${input.reason}, ${await masked(tx, v, o, input.details)}, ${o.status})`);
    await setStatus(tx, o.id, "disputed", sql`, auto_complete_at = null`);
    await addEvent(tx, { orderId: o.id, actor: a.actor, actorId: a.actorId, kind: "dispute_opened", detail: { reason: input.reason } });
  });

  const changeRequest = (who: Who, id: string, input: z.output<typeof changeRequestSchema>) => step(who, id, async (tx, o, v) => {
    if (v.role === "brand") requireBrandManager(v.brand);
    if (!CHANGEABLE.includes(o.status)) throw conflict("Changes can be asked for while the order is funded and not yet completed.");
    if (input.kind === "price" && input.extraAmountMinor < 100) throw new AppError("VALIDATION_FAILED", "Enter the extra amount.", { reason: "amount" });
    if (input.kind === "deadline" && !input.newDueDate) throw new AppError("VALIDATION_FAILED", "Choose the new deadline.", { reason: "date" });
    const a = actorOf(v);
    try {
      await tx.execute(sql`insert into escrow.order_change_requests (order_id, requested_by_role, requested_by_user_id, kind, description, new_due_at, extra_amount_minor)
        values (${o.id}, ${a.actor}, ${a.actorId}, ${input.kind}, ${await masked(tx, v, o, input.description)},
          ${input.kind === "deadline" && input.newDueDate ? new Date(`${input.newDueDate}T23:59:59Z`).toISOString() : null}, ${input.kind === "price" ? input.extraAmountMinor : 0})`);
    } catch (err) {
      if ((err as { cause?: { code?: string } }).cause?.code === "23505") throw conflict("A change request is already waiting for an answer.", "pending");
      throw err;
    }
    await addEvent(tx, { orderId: o.id, actor: a.actor, actorId: a.actorId, kind: "change_requested", detail: { kind: input.kind } });
  });

  /**
   * The other side accepts or declines; the requester may withdraw. An accepted price change becomes a linked order the
   * brand funds before the extra work (spec case 14: work stays scoped to the funded amount until the extra clears).
   */
  const answerChange = (who: Who, id: string, changeId: string, answer: "accept" | "decline" | "withdraw") => step(who, id, async (tx, o, v) => {
    if (v.role === "brand") requireBrandManager(v.brand);
    const [cr] = await tx.execute<{ id: string; requested_by_role: "brand" | "creator"; kind: "scope" | "deadline" | "price"; description: string; extra_amount_minor: string; status: string }>(sql`
      select id, requested_by_role, kind, description, extra_amount_minor::text extra_amount_minor, status from escrow.order_change_requests where id = ${changeId} and order_id = ${o.id} for update`);
    if (!cr || cr.status !== "pending") throw conflict("This change request is no longer open.");
    const a = actorOf(v);
    const mine = cr.requested_by_role === a.actor;
    if (answer === "withdraw" ? !mine : mine) throw new AppError("FORBIDDEN", answer === "withdraw" ? "Only the person who asked can withdraw it." : "The other side answers a change request.", { reason: "side" });
    const status = answer === "accept" ? "accepted" : answer === "decline" ? "declined" : "withdrawn";
    let funding: string | null = null;
    if (status === "accepted" && cr.kind === "price") {
      await requireLiveMoney(tx);
      const extra = BigInt(cr.extra_amount_minor);
      const parent = o.contract_snapshot;
      const s: Snapshot = {
        ...parent, title: `Change order: ${parent.title}`.slice(0, 160), brief: cr.description,
        milestones: [{ title: "Extra work agreed in the change request", amountMinor: Number(extra), dueDate: null }], termsAcceptedAt: now().toISOString(), changeRequestId: cr.id,
      };
      funding = await insertOrder(tx, o.brand_workspace_id, o.creator_id, splitGross(extra, o.commission_bps, o.tax_bps), s, 0, o.id, a.actorId, a.actor);
      await setStatus(tx, funding, "awaiting_deposit", sql`, creator_accepted_at = ${now().toISOString()}`);
    }
    await tx.execute(sql`update escrow.order_change_requests set status = ${status}, responded_by_user_id = ${a.actorId}, responded_at = ${now().toISOString()}, funding_order_id = ${funding} where id = ${cr.id}`);
    await addEvent(tx, { orderId: o.id, actor: a.actor, actorId: a.actorId, kind: `change_${status}`, detail: funding ? { fundingOrderId: funding } : null });
  });

  /**
   * One review per side, once the work is complete (the database checks it too). Double-blind (0165): the other side
   * sees it when they review too (both open at once) or when the window passes. Brands: owner or admin only; creators:
   * the verified owner of the profile, not a manager. Contact details are hidden and the review flagged for staff.
   */
  const reviewerOf = async (tx: SystemTx, o: OrderRow, v: Viewer) => {
    if (v.role === "brand") { requireBrandManager(v.brand); return; }
    if (!(await creatorsOf(tx, v.userId)).ownerOf.includes(o.creator_id)) {
      throw new AppError("FORBIDDEN", "Only the verified owner of this creator profile can do this.", { reason: "not_owner" });
    }
  };
  const review = (who: Who, id: string, rating: number, comment: string) => step(who, id, async (tx, o, v) => {
    if (!REVIEWABLE.includes(o.status)) throw conflict("Reviews open once the order is completed.");
    await reviewerOf(tx, o, v);
    const a = actorOf(v);
    const [split] = await tx.execute<{ n: number }>(sql`select count(*)::int n from escrow.order_disputes where order_id = ${o.id} and resolution = 'split'`);
    if ((split?.n ?? 0) > 0) throw conflict("This order was settled by a split decision, so it is not reviewed.", "split_dispute");
    const [existing] = await tx.execute<{ rating: number; comment: string }>(sql`select rating, comment from escrow.order_reviews where order_id = ${o.id} and reviewer_role = ${a.actor}`);
    if (existing) {
      if (existing.rating === rating) return; // the same review sent twice: already saved
      throw conflict("You already reviewed this order.", "already");
    }
    // The window closes at the shared reveal time: no review once the other side's could be read (security review, 30 Dec).
    const [win] = await tx.execute<{ at: string }>(sql`select coalesce((select reveal_at from escrow.order_reviews where order_id = ${o.id} limit 1), escrow.review_reveal_at(${o.id})) at`);
    if (win && now().getTime() >= new Date(win.at).getTime()) throw conflict("The review window for this order has closed.", "review_window_closed");
    const text = comment ? await masked(tx, v, o, comment, "order_review") : "";
    await tx.execute(sql`insert into escrow.order_reviews (order_id, reviewer_role, reviewer_user_id, rating, comment, status)
      values (${o.id}, ${a.actor}, ${a.actorId}, ${rating}, ${text}, ${text === comment ? "visible" : "flagged"})`);
    await addEvent(tx, { orderId: o.id, actor: a.actor, actorId: a.actorId, kind: "reviewed", detail: null });
    const [other] = await tx.execute<{ n: number }>(sql`select count(*)::int n from escrow.order_reviews where order_id = ${o.id} and reviewer_role <> ${a.actor}`);
    if ((other?.n ?? 0) > 0) {
      await stampReveals(tx, sql`select ${o.id}::uuid`, now());
    } else if (a.actor === "creator") {
      // The brand's owners and admins get an in-app notice (never an email); the creator sees the sealed review on the deal.
      await tx.execute(sql`select escrow.notify_review_waiting(${o.id})`);
    }
  });

  /** One public reply to the other side's review, after the reveal (0162; both sides since 0165): never edited; masked. */
  const replyToReview = (who: Who, id: string, text: string) => step(who, id, async (tx, o, v) => {
    await reviewerOf(tx, o, v);
    const a = actorOf(v);
    await stampReveals(tx, sql`select ${o.id}::uuid`, now());
    const [r] = await tx.execute<{ id: string; reply: string | null; revealed_at: string | null }>(sql`
      select id, reply, revealed_at from escrow.order_reviews where order_id = ${o.id} and reviewer_role <> ${a.actor} and status <> 'hidden' for update`);
    if (!r) throw conflict("There is no review to reply to.", "no_review");
    if (r.revealed_at === null) throw conflict("You can reply once the review is revealed.", "sealed");
    if (r.reply !== null) throw conflict("You already replied to this review.", "already");
    const body = await masked(tx, v, o, text, "order_review");
    await tx.execute(sql`update escrow.order_reviews set reply = ${body}, replied_at = ${now().toISOString()}, replied_by_user_id = ${a.actorId}
      ${body === text ? sql`` : sql`, status = case when status = 'visible' then 'flagged' else status end`} where id = ${r.id}`);
    await addEvent(tx, { orderId: o.id, actor: a.actor, actorId: a.actorId, kind: "review_replied", detail: null });
  });

  /** Either person on the order reports the other side's revealed review: staff decide (it stays shown, marked flagged). */
  const flagReview = (who: Who, id: string, reason: string, note: string) => step(who, id, async (tx, o, v) => {
    const a = actorOf(v);
    await stampReveals(tx, sql`select ${o.id}::uuid`, now());
    const [r] = await tx.execute<{ id: string; revealed_at: string | null }>(sql`
      select id, revealed_at from escrow.order_reviews where order_id = ${o.id} and reviewer_role <> ${a.actor} and status <> 'hidden' for update`);
    if (!r || r.revealed_at === null) throw conflict("There is no review to report.", "no_review");
    await tx.execute(sql`insert into escrow.review_flags (review_id, flagged_by_user_id, reason, note) values (${r.id}, ${a.actorId}, ${reason}, ${note || null})
      on conflict (review_id, flagged_by_user_id) do nothing`);
    await tx.execute(sql`update escrow.order_reviews set status = 'flagged' where id = ${r.id} and status = 'visible'`);
  });

  /** Brands' revealed reviews of a creator's completed orders, for the creator's profile (no brand name, no order details). */
  async function creatorReviews(b: BrandCtx, creatorId: string, page?: { limit: number; offset: number }): Promise<CreatorDealReviews> {
    if (!(await d.visibleToBrand(b, creatorId))) throw new AppError("NOT_FOUND", "Creator not found");
    return d.db.withSystem((tx) => creatorReviewSummary(tx, creatorId, now(), page));
  }

  /** A brand's public profile (0165). */
  const brandProfileOf = (workspaceId: string, viewerWorkspaceId: string | null) =>
    d.db.withSystem((tx) => brandProfile(tx, workspaceId, now(), viewerWorkspaceId === workspaceId));

  const offers = createCustomOffers({ db: d.db, mask: d.mask, now, visibleToBrand: d.visibleToBrand, createOfferIn });
  return { ...offers, replyToReview, flagReview, brandProfileOf, creatorReviews, createOffer, fundNow, submitDeposit, cancel, requestRefund, approve, requestRevision, accept, decline, start, deliver, message, dispute, changeRequest, answerChange, review };
}
export type Deals = ReturnType<typeof createDeals>;
