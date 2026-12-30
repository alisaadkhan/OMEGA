import { sql } from "drizzle-orm";
import type { DealAction, OrderSummary, Workroom } from "@mushin/contracts";
import type { SystemTx } from "@mushin/db";
import {
  balance, CHANGEABLE, creatorsOf, DISPUTABLE, iso, isoNow, isClaimed, REVIEWABLE, waitingFor, type OrderRow, type Viewer,
} from "./orders";
import { depositReference } from "./manual-rail";
import { readPolicy } from "./policy";
import { counterpartRating, orderReviews } from "./reviews";

/**
 * The Unified Order Workroom (spec D.5): one read for both sides. The creator never sees the brand's deposit receipts;
 * neither side sees the other's user ids, only "brand" / "creator". Actions list only what the viewer may do now (the
 * step itself checks again under the order's lock).
 */
async function parties(tx: SystemTx, rows: OrderRow[]) {
  if (!rows.length) return { creators: new Map<string, { name: string; avatarUrl: string | null }>(), brands: new Map<string, string>() };
  const cids = [...new Set(rows.map((r) => r.creator_id))];
  const wids = [...new Set(rows.map((r) => r.brand_workspace_id))];
  const cs = await tx.execute<{ id: string; display_name: string; avatar_url: string | null }>(sql`
    select c.id, c.display_name, (select p.avatar_url from gcp.creator_profiles p where p.creator_id = c.id and p.avatar_url is not null limit 1) avatar_url
    from gcp.creators c where c.id in ${cids}`);
  const ws = await tx.execute<{ id: string; name: string }>(sql`select id, name from escrow.brand_names(array[${sql.join(wids.map((w) => sql`${w}`), sql`, `)}]::uuid[])`);
  return { creators: new Map(cs.map((c) => [c.id, { name: c.display_name, avatarUrl: c.avatar_url }])), brands: new Map(ws.map((w) => [w.id, w.name])) };
}

export async function summaries(tx: SystemTx, rows: OrderRow[], role: "brand" | "creator"): Promise<OrderSummary[]> {
  const p = await parties(tx, rows);
  // One rating per other party (lists are short; a transaction runs one query at a time).
  const ratings = new Map<string, { average: number | null; count: number }>();
  for (const o of rows) {
    const key = role === "brand" ? o.creator_id : o.brand_workspace_id;
    if (!ratings.has(key)) ratings.set(key, await counterpartRating(tx, o, role));
  }
  return rows.map((o) => ({
    id: o.id,
    title: o.contract_snapshot.title,
    status: o.status,
    role,
    creator: { id: o.creator_id, name: p.creators.get(o.creator_id)?.name ?? "Creator", avatarUrl: p.creators.get(o.creator_id)?.avatarUrl ?? null },
    brand: { id: o.brand_workspace_id, name: (p.brands.get(o.brand_workspace_id) ?? "").trim() || "A brand" },
    grossMinor: Number(o.gross_minor), commissionMinor: Number(o.commission_minor), taxMinor: Number(o.tax_minor), netMinor: Number(o.net_minor),
    currency: "PKR",
    waitingFor: waitingFor(o, role),
    parentOrderId: o.parent_order_id,
    createdAt: isoNow(o.created_at), updatedAt: isoNow(o.updated_at),
    counterpartRating: ratings.get(role === "brand" ? o.creator_id : o.brand_workspace_id) ?? { average: null, count: 0 },
  }));
}

const EVENT_TEXT: Record<string, string> = {
  offer_sent: "Offer sent", change_order_created: "Change order created for the extra amount", funding_started: "The brand chose to fund now",
  accepted: "The creator accepted", declined: "The creator declined", cancelled: "Cancelled", deposit_submitted: "Deposit receipt sent for checking",
  deposit_verified: "MUSHIN confirmed the deposit", deposit_rejected: "MUSHIN could not match the deposit receipt", started: "Work started",
  delivered_part: "Delivery added", revision_requested: "Revision requested", completed: "Completed", refund_requested: "Refund requested before work started",
  dispute_opened: "Dispute opened", dispute_resolved: "MUSHIN resolved the dispute", change_requested: "Change requested", change_accepted: "Change accepted",
  change_declined: "Change declined", change_withdrawn: "Change withdrawn", reviewed: "Review left", review_replied: "Reply to a review", custom_offer_accepted: "Created from the creator's custom offer", refund_sent: "Refund sent", payout_sent: "Payout sent",
  payout_hold_released: "The creator is verified: payment moved to clearing", payout_queued: "Payment cleared: payout queued", expired_unclaimed: "Expired: the creator did not claim the order in time",
  claim_reminder: "Reminder sent to the creator to claim the order", auto_released: "Approved automatically after the review window",
};

export async function workroom(tx: SystemTx, o: OrderRow, v: Viewer, now: Date = new Date()): Promise<Workroom> {
  const role = v.role;
  const [summary] = await summaries(tx, [o], role);
  if (!summary) throw new Error("order summary missing");
  const policy = await readPolicy(tx);
  const milestones = await tx.execute<{ id: string; position: number; title: string; amount_minor: string; due_at: string | null; status: "open" | "delivered" | "approved" }>(sql`
    select id, position, title, amount_minor::text amount_minor, due_at, status from escrow.order_milestones where order_id = ${o.id} order by position`);
  const deliverables = await tx.execute<{ id: string; milestone_id: string | null; note: string; links: string[]; revision_round: number; created_at: string }>(sql`
    select id, milestone_id, note, links, revision_round, created_at from escrow.order_deliverables where order_id = ${o.id} order by created_at`);
  const events = await tx.execute<{ id: number; actor: "brand" | "creator" | "staff" | "system"; kind: string; body: string | null; created_at: string }>(sql`
    select id, actor, kind, body, created_at from escrow.order_events where order_id = ${o.id} order by id limit 500`);
  const changes = await tx.execute<{ id: string; requested_by_role: "brand" | "creator"; kind: "scope" | "deadline" | "price"; description: string; new_due_at: string | null; extra_amount_minor: string; status: "pending" | "accepted" | "declined" | "withdrawn"; funding_order_id: string | null; created_at: string; responded_at: string | null }>(sql`
    select id, requested_by_role, kind, description, new_due_at, extra_amount_minor::text extra_amount_minor, status, funding_order_id, created_at, responded_at
    from escrow.order_change_requests where order_id = ${o.id} order by created_at`);
  const [dispute] = await tx.execute<{ id: string; opened_by_role: "brand" | "creator"; reason: string; details: string; status: "open" | "resolved"; resolution: "full_release" | "full_refund" | "split" | null; creator_share_minor: string | null; resolution_note: string | null; created_at: string; resolved_at: string | null }>(sql`
    select id, opened_by_role, reason, details, status, resolution, creator_share_minor::text creator_share_minor, resolution_note, created_at, resolved_at
    from escrow.order_disputes where order_id = ${o.id} order by created_at desc limit 1`);
  const deposits = role === "brand" ? await tx.execute<{ id: string; transfer_reference: string; amount_minor: string; status: "submitted" | "verified" | "rejected"; review_note: string | null; created_at: string; reviewed_at: string | null }>(sql`
    select id, transfer_reference, amount_minor::text amount_minor, status, review_note, created_at, reviewed_at from escrow.deposit_submissions where order_id = ${o.id} order by created_at`) : [];
  const invoices = await tx.execute<{ id: string; number: string; kind: "deposit_receipt" | "commission_invoice" | "creator_statement"; lines: Workroom["invoices"][number]["lines"]; total_minor: string; issued_at: string }>(sql`
    select id, number, kind, lines, total_minor::text total_minor, issued_at from escrow.order_invoices where order_id = ${o.id}
      and kind in ${role === "brand" ? ["deposit_receipt", "commission_invoice"] : ["creator_statement"]} order by issued_at`);
  const { reviews, revealAt } = await orderReviews(tx, o.id, role, now);
  const held = (await balance(tx, o.id, "escrow_hold")) + (await balance(tx, o.id, "escrow_awaiting_claim"));
  const released = (await balance(tx, o.id, "creator_payable")) + (await balance(tx, o.id, "payable_awaiting_claim")) + (await balance(tx, o.id, "payout_disbursed"));
  const deadline = [...changes].reverse().find((c) => c.kind === "deadline" && c.status === "accepted")?.new_due_at ?? milestones.at(-1)?.due_at ?? null;

  const pendingChange = changes.find((c) => c.status === "pending");
  const manager = v.role === "creator" || v.brand.role === "owner" || v.brand.role === "admin";
  const actions: DealAction[] = [];
  const add = (ok: boolean, a: DealAction) => { if (ok) actions.push(a); };
  if (role === "brand") {
    const waitingDeposit = deposits.some((d) => d.status === "submitted");
    add(manager && policy.live_money_enabled && o.status === "offer_sent" && !(await isClaimed(tx, o.creator_id)), "fund_now");
    add(manager && policy.live_money_enabled && o.status === "awaiting_deposit" && !waitingDeposit, "submit_deposit");
    add(manager && ["draft", "offer_sent", "awaiting_deposit"].includes(o.status) && !waitingDeposit, "cancel");
    add(manager && o.status === "funded" && !o.refund_requested_at, "request_refund");
    add(manager && o.status === "delivered", "approve");
    add(manager && o.status === "delivered" && o.revisions_used < o.revisions_allowed, "request_revision");
  } else {
    add(o.status === "offer_sent" || o.status === "funded_awaiting_claim", "accept");
    add(o.status === "offer_sent" || o.status === "funded_awaiting_claim", "decline");
    add(o.status === "funded" && !o.refund_requested_at, "start");
    add(o.status === "in_progress" || o.status === "revision_requested", "deliver");
  }
  add(manager && DISPUTABLE.includes(o.status), "dispute");
  add(manager && CHANGEABLE.includes(o.status) && !pendingChange, "change_request");
  add(manager && !!pendingChange, "answer_change");
  add(o.status !== "cancelled", "message");
  // Reviews (0165): brand owner/admin or the creator profile's verified owner; one each, one reply to the other side.
  const reviewer = role === "brand" ? manager : (await creatorsOf(tx, v.userId)).ownerOf.includes(o.creator_id);
  const [split] = await tx.execute<{ n: number }>(sql`select count(*)::int n from escrow.order_disputes where order_id = ${o.id} and resolution = 'split'`);
  const theirs = reviews.find((r) => !r.mine);
  // No review once the window has closed (security review, 30 Dec): the other side's review may already be readable.
  const [win] = REVIEWABLE.includes(o.status) ? await tx.execute<{ at: string }>(sql`select coalesce((select reveal_at from escrow.order_reviews where order_id = ${o.id} limit 1), escrow.review_reveal_at(${o.id})) at`) : [];
  const windowOpen = !!win && now.getTime() < new Date(win.at).getTime();
  add(reviewer && REVIEWABLE.includes(o.status) && (split?.n ?? 0) === 0 && !reviews.some((r) => r.mine) && windowOpen, "review");
  add(reviewer && theirs?.state === "revealed" && theirs.reply === null, "reply_review");
  add(theirs?.state === "revealed" && !theirs.flagged, "flag_review");

  return {
    order: {
      ...summary,
      brief: o.contract_snapshot.brief, usageRights: o.contract_snapshot.usageRights, revisionsAllowed: o.revisions_allowed, revisionsUsed: o.revisions_used,
      deliveredAt: iso(o.delivered_at), autoCompleteAt: iso(o.auto_complete_at), clearanceAt: iso(o.clearance_at), claimExpiresAt: iso(o.claim_expires_at),
      refundRequestedAt: iso(o.refund_requested_at), dueAt: iso(deadline),
    },
    liveMoney: policy.live_money_enabled,
    depositReference: role === "brand" ? depositReference(o.id) : null,
    actions,
    milestones: milestones.map((m) => ({ id: m.id, position: m.position, title: m.title, amountMinor: Number(m.amount_minor), dueAt: iso(m.due_at), status: m.status })),
    deliverables: deliverables.map((x) => ({ id: x.id, milestoneId: x.milestone_id, note: x.note, links: x.links, revisionRound: x.revision_round, createdAt: isoNow(x.created_at) })),
    timeline: events.map((e) => ({
      id: Number(e.id), actor: e.actor, kind: e.kind, text: e.kind === "message" || e.kind.startsWith("notice_") ? (e.body ?? "") : [EVENT_TEXT[e.kind] ?? e.kind.replace(/_/g, " "), e.body].filter(Boolean).join(": "),
      message: e.kind === "message", masked: /\[(phone|email|messaging link|payment link|handle) hidden\]/.test(e.body ?? ""), at: isoNow(e.created_at),
    })),
    changeRequests: changes.map((c) => ({
      id: c.id, requestedBy: c.requested_by_role, kind: c.kind, description: c.description, newDueAt: iso(c.new_due_at), extraAmountMinor: Number(c.extra_amount_minor),
      status: c.status, fundingOrderId: c.funding_order_id, createdAt: isoNow(c.created_at), respondedAt: iso(c.responded_at), mine: c.requested_by_role === role,
    })),
    dispute: dispute ? {
      id: dispute.id, openedBy: dispute.opened_by_role, reason: dispute.reason, details: dispute.details, status: dispute.status, resolution: dispute.resolution,
      creatorShareMinor: dispute.creator_share_minor === null ? null : Number(dispute.creator_share_minor), resolutionNote: dispute.resolution_note, createdAt: isoNow(dispute.created_at), resolvedAt: iso(dispute.resolved_at),
    } : null,
    deposits: deposits.map((x) => ({ id: x.id, transferReference: x.transfer_reference, amountMinor: Number(x.amount_minor), status: x.status, reviewNote: x.review_note, createdAt: isoNow(x.created_at), reviewedAt: iso(x.reviewed_at) })),
    invoices: invoices.map((x) => ({ id: x.id, number: x.number, kind: x.kind, lines: x.lines, totalMinor: Number(x.total_minor), issuedAt: isoNow(x.issued_at) })),
    reviews,
    reviewRevealAt: revealAt,
    counterpartRating: await counterpartRating(tx, o, role),
    money: { heldMinor: Number(held), releasedMinor: Number(released), refundedMinor: Number(await balance(tx, o.id, "brand_refund")), paidMinor: Number(await balance(tx, o.id, "payout_disbursed")) },
  };
}
