import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { AppError } from "@mushin/core";
import { claimQueueFilterSchema, leakageDecisionSchema, PROOF_MAX_BYTES, leakageListSchema, staffClaimDecisionSchema, staffClaimListSchema, staffDemographicsDecisionSchema, staffDemographicsListSchema } from "@mushin/contracts";
import type { Db, SystemTx } from "@mushin/db";
import type { ObjectStorage } from "@mushin/integrations";
import type { PreHandler } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import { recordStaffAudit, type StaffAction, type StaffPrincipal } from "../staff/index";
import { canTransition, type ClaimState, type VerificationMethod } from "./claim-state";
import { PROOF_BUCKET, type ClaimCore } from "./claims";
import type { createMethods } from "./methods";
import * as repo from "./repository";

/**
 * /_omega_ Creator Claims, Demographics Verification and Contact-sharing queues (Stage 2). Server-side permissions
 * (permissions.ts: decide actions need two-factor), every decision written to the append-only staff audit log and the
 * claim's attempts log. Staff approve only against a proof they can see (screenshot, DM code, bio code, link page).
 */
type Deps = { db: Db; storage: ObjectStorage | null; core: ClaimCore; methods: ReturnType<typeof createMethods>; reindex: (ids: string[]) => Promise<void>; requireStaff: (a: StaffAction) => PreHandler };
const idParams = z.object({ id: z.uuid() });
const FILTER: Record<z.output<typeof claimQueueFilterSchema>, ReturnType<typeof sql>> = {
  pending_review: sql`k.state = 'pending_review'`,
  auto_verified: sql`k.state = 'auto_verified_via_anchor'`,
  managers: sql`k.relationship = 'authorized_manager' and k.state not in ('rejected')`,
  disputed: sql`k.state in ('disputed_claim', 'suspended')`,
  rejected: sql`k.state = 'rejected'`,
};

const staffOf = (req: FastifyRequest): StaffPrincipal => {
  if (!req.staff) throw new AppError("UNAUTHENTICATED", "Admin authentication required");
  return req.staff;
};
const audit = (tx: SystemTx, req: FastifyRequest, action: string, targetType: string, targetId: string, metadata: Record<string, unknown>) =>
  recordStaffAudit(tx, { staffId: staffOf(req).staffId, action, targetType, targetId, ip: req.ip, requestId: req.id, metadata });

async function sendImage(d: Deps, reply: FastifyReply, key: string | null, type: string | null) {
  if (!key || !type || !d.storage) throw new AppError("NOT_FOUND", "No image");
  const bytes = await d.storage.get(PROOF_BUCKET, key, { maxBytes: PROOF_MAX_BYTES });
  if (!bytes || bytes.length > PROOF_MAX_BYTES) throw new AppError("NOT_FOUND", "No image");
  return reply.header("cache-control", "no-store").header("x-content-type-options", "nosniff").header("content-disposition", "inline").type(type).send(Buffer.from(bytes));
}

export function registerCreatorStaffRoutes(app: FastifyInstance, d: Deps): void {
  const r = d.requireStaff;

  app.get("/admin/v1/creator-claims", { preHandler: r("creator_claims.read") }, async (req, reply) => {
    const filter = parseInput(z.object({ filter: claimQueueFilterSchema.default("pending_review") }), req.query).filter;
    const out = await d.db.withSystem(async (tx) => {
      const rows = await tx.execute<{
        id: string; state: ClaimState; relationship: "owner" | "authorized_manager"; method: VerificationMethod | null; state_reason: string | null; platform: "instagram" | "tiktok" | "youtube" | "facebook";
        handle: string; canonical_url: string; creator_id: string; display_name: string; protected_minor: boolean; account_id: string; email: string; account_status: "active" | "suspended";
        other_claims: number; other_claimants: number; created_at: string; updated_at: string;
      }>(sql`
        select k.id, k.state, k.relationship, k.method, k.state_reason, p.platform, p.handle, p.canonical_url, c.id creator_id, c.display_name,
          (c.is_minor and c.minor_override_by_staff_id is null) protected_minor, a.id account_id, coalesce(creator.user_email(a.user_id), '') email, a.status account_status,
          (select count(*)::int from creator.claims o where o.account_id = a.id and o.id <> k.id) other_claims,
          (select count(*)::int from creator.claims o where o.profile_id = k.profile_id and o.id <> k.id and o.state <> 'rejected') other_claimants,
          k.created_at, k.updated_at
        from creator.claims k join gcp.creator_profiles p on p.id = k.profile_id join gcp.creators c on c.id = p.creator_id
        join creator.accounts a on a.id = k.account_id
        where ${FILTER[filter]} order by k.updated_at desc limit 100`);
      const ids = rows.map((x) => x.id);
      const attempts = ids.length ? await tx.execute<{ id: string; claim_id: string; method: string; result: string; detail: string | null; source_url: string | null; has_image: boolean; reviewer: string | null; created_at: string }>(sql`
        select v.id, v.claim_id, v.method, v.result, v.detail, v.source_url, v.storage_key is not null has_image, s.name reviewer, v.created_at
        from creator.verification_attempts v left join staff.staff_users s on s.id = v.reviewed_by_staff_id
        where v.claim_id in ${ids} order by v.created_at desc limit 500`) : [];
      const counts = await tx.execute<{ f: string; n: number }>(sql`
        select 'pending_review' f, count(*)::int n from creator.claims k where ${FILTER.pending_review}
        union all select 'auto_verified', count(*)::int from creator.claims k where ${FILTER.auto_verified}
        union all select 'managers', count(*)::int from creator.claims k where ${FILTER.managers}
        union all select 'disputed', count(*)::int from creator.claims k where ${FILTER.disputed}
        union all select 'rejected', count(*)::int from creator.claims k where ${FILTER.rejected}`);
      const events = await tx.execute<{ id: string; kind: string; handle: string | null; created_at: string }>(sql`
        select e.id, e.kind, p.handle, e.created_at from creator.security_events e left join gcp.creator_profiles p on p.id = e.profile_id order by e.created_at desc limit 20`);
      return {
        claims: rows.map((x) => ({
          id: x.id, state: x.state, relationship: x.relationship, method: x.method, stateReason: x.state_reason, platform: x.platform, handle: x.handle, url: x.canonical_url,
          creatorId: x.creator_id, creatorName: x.display_name, protectedMinor: x.protected_minor,
          claimant: { accountId: x.account_id, email: x.email, status: x.account_status, otherClaims: x.other_claims }, otherClaimants: x.other_claimants,
          attempts: attempts.filter((t) => t.claim_id === x.id).slice(0, 20).map((t) => ({ id: t.id, method: t.method, result: t.result, detail: t.detail, sourceUrl: t.source_url, hasImage: t.has_image, reviewedBy: t.reviewer, at: new Date(t.created_at).toISOString() })),
          createdAt: new Date(x.created_at).toISOString(), updatedAt: new Date(x.updated_at).toISOString(),
        })),
        counts: Object.fromEntries(counts.map((c) => [c.f, c.n])) as Record<z.output<typeof claimQueueFilterSchema>, number>,
        securityEvents: events.map((e) => ({ id: e.id, kind: e.kind, handle: e.handle, at: new Date(e.created_at).toISOString() })),
      };
    });
    return sendOk(reply, staffClaimListSchema, out);
  });

  app.get("/admin/v1/creator-claims/attempts/:id/image", { preHandler: r("creator_claims.proof.read") }, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    const row = await d.db.withSystem(async (tx) => {
      const [a] = await tx.execute<{ storage_key: string | null; content_type: string | null; claim_id: string | null }>(sql`select storage_key, content_type, claim_id from creator.verification_attempts where id = ${id}`);
      if (a?.storage_key) await audit(tx, req, "creator_claims.proof.read", "creator_claim", a.claim_id ?? id, { attemptId: id });
      return a;
    });
    return sendImage(d, reply, row?.storage_key ?? null, row?.content_type ?? null);
  });

  app.post("/admin/v1/creator-claims/:id/decision", { preHandler: r("creator_claims.decide") }, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    const body = parseInput(staffClaimDecisionSchema, req.body);
    const staffId = staffOf(req).staffId;
    const result = await d.db.withSystem(async (tx) => {
      const c = await repo.claimById(tx, id);
      if (!c) throw new AppError("NOT_FOUND", "Claim not found");
      const move = async (to: ClaimState) => {
        if (c.state === to) return;
        if (!canTransition(c.state, to)) throw new AppError("CONFLICT", `A ${c.state.replace(/_/g, " ")} claim cannot become ${to.replace(/_/g, " ")}.`);
        await repo.moveClaim(tx, c.id, to, { reason: `staff: ${body.reason}`.slice(0, 500) });
      };
      let outcome: string = body.decision;
      let reindex: string[] = [];
      if (body.decision === "approve") {
        if (c.state === "auto_verified_via_anchor") {
          await move("verified_anchor");
        } else {
          const proof = await proofToApprove(tx, c, body.dmCode);
          const v = await d.core.verify(tx, c, proof.method, { evidenceUrl: proof.evidenceUrl, reviewedBy: staffId });
          outcome = v.outcome;
          reindex = v.reindex;
        }
      } else if (body.decision === "reject") {
        await move("rejected");
      } else if (body.decision === "freeze") {
        await move(c.state === "verified_anchor" || c.state === "auto_verified_via_anchor" ? "suspended" : "disputed_claim");
      } else if (body.decision === "unfreeze") {
        if (!c.method) throw new AppError("CONFLICT", "This claim has no proof to restore. Approve it with a proof instead.");
        if (c.relationship === "owner" && (await repo.otherVerifiedOwner(tx, c.profile_id, c.account_id))) throw new AppError("CONFLICT", "Another account is the verified owner. Freeze that claim first.");
        const anchor = await repo.verifiedAnchor(tx, c.account_id);
        await move("verified_anchor");
        // An account it added that waits for verification joins the catalogue again, as on approval (third security review).
        const [acct] = await tx.execute<{ status: string }>(sql`select status from creator.accounts where id = ${c.account_id}`);
        if (acct?.status === "active") reindex = await repo.settleVerifiedProfile(tx, c.profile_id, c.relationship === "owner" && anchor && anchor.id !== c.id ? anchor.creator_id : null, c.account_id);
      } else {
        // An impersonator keeps nothing (security review): every other claim of the account is frozen (verified) or
        // rejected (open), and brands stop seeing what it published (marketplaceFor reads active, verified owners only).
        const reason = `impersonator: ${body.reason}`.slice(0, 500);
        const others = await tx.execute<{ id: string; state: ClaimState; creator_id: string }>(sql`
          select k.id, k.state, p.creator_id from creator.claims k join gcp.creator_profiles p on p.id = k.profile_id
          where k.account_id = ${c.account_id} and k.id <> ${c.id} and k.state not in ('suspended', 'rejected') for update of k`);
        for (const o of others) {
          await repo.moveClaim(tx, o.id, o.state === "verified_anchor" || o.state === "auto_verified_via_anchor" ? "suspended" : "rejected", { reason });
          reindex.push(o.creator_id);
        }
        if (c.state === "verified_anchor") await move("suspended");
        await repo.moveClaim(tx, c.id, "rejected", { reason });
        await tx.execute(sql`update creator.accounts set status = 'suspended' where id = ${c.account_id}`);
        // Accounts it added itself leave the creators they were merged into (second security review, 26 Dec).
        reindex.push(...(await repo.unsettleProfilesOf(tx, c.account_id)));
        // A removal it lifted by re-listing an account goes back on the do-not-re-add list (review, 28 Dec).
        const [restored] = await tx.execute<{ n: number }>(sql`select creator.relist_restore(${c.account_id}::uuid) n`);
        if ((restored?.n ?? 0) > 0) await repo.securityEvent(tx, { kind: "relist_restored", claimId: c.id, detail: { entriesRestored: restored?.n ?? 0 } });
        await repo.securityEvent(tx, { kind: "impersonator_marked", profileId: c.profile_id, claimId: c.id });
      }
      const label = { approve: "approved", reject: "rejected", freeze: "frozen", unfreeze: "approved", mark_impersonator: "impersonator" }[body.decision];
      await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method: "staff_decision", result: label, detail: body.reason, reviewedBy: staffId });
      await audit(tx, req, `creator_claims.${body.decision}`, "creator_claim", c.id, { from: c.state, outcome, reason: body.reason });
      return { outcome, reindex: [...reindex, c.creator_id] };
    });
    await d.reindex(result.reindex);
    return reply.send({ ok: true, outcome: result.outcome });
  });

  /** The proof a staff approval stands on: the DM code they typed, else the newest screenshot, bio code or link page. */
  async function proofToApprove(tx: SystemTx, c: repo.ClaimRow, dmCode: string | undefined): Promise<{ method: VerificationMethod; evidenceUrl: string | null }> {
    if (dmCode) {
      if (!(await d.methods.useDmCode(tx, c.id, dmCode))) throw new AppError("CONFLICT", "That code does not match the creator's open DM code.");
      return { method: "tier3b_dm", evidenceUrl: null };
    }
    const [a] = await tx.execute<{ method: VerificationMethod; source_url: string | null; storage_key: string | null }>(sql`
      select method, source_url, storage_key from creator.verification_attempts
      where claim_id = ${c.id} and result in ('pending_review', 'shared_link_hub') and method in ('tier3d_screenshot', 'tier3c_bio_code', 'tier3a_anchor_link')
        and (method <> 'tier3d_screenshot' or storage_key is not null) and (method <> 'tier3c_bio_code' or detail is distinct from 'code issued')
      order by created_at desc limit 1`);
    if (!a) throw new AppError("CONFLICT", "There is no proof to approve yet. Ask the creator for a screenshot or a DM code.");
    if (a.method === "tier3c_bio_code") await tx.execute(sql`update creator.verification_codes set used_at = now() where claim_id = ${c.id} and method = 'tier3c_bio_code' and used_at is null`);
    return { method: a.method, evidenceUrl: a.method === "tier3d_screenshot" ? null : (a.source_url ?? c.canonical_url) };
  }

  app.get("/admin/v1/creator-demographics", { preHandler: r("creator_demographics.read") }, async (_req, reply) => {
    const rows = await d.db.withSystem((tx) => tx.execute<{ id: string; platform: "instagram" | "tiktok" | "youtube" | "facebook"; handle: string; display_name: string; status: "self_reported" | "pending_verification" | "verified" | "rejected"; breakdown: never; has_proof: boolean; updated_at: string }>(sql`
      select d.id, p.platform, p.handle, c.display_name, d.status, d.breakdown, d.proof_storage_key is not null has_proof, d.updated_at
      from creator.demographics d join gcp.creator_profiles p on p.id = d.profile_id join gcp.creators c on c.id = p.creator_id
      where d.status = 'pending_verification' order by d.updated_at limit 100`));
    return sendOk(reply, staffDemographicsListSchema, { items: rows.map((x) => ({ id: x.id, platform: x.platform, handle: x.handle, creatorName: x.display_name, status: x.status, breakdown: x.breakdown, hasProof: x.has_proof, updatedAt: new Date(x.updated_at).toISOString() })) });
  });

  app.get("/admin/v1/creator-demographics/:id/proof", { preHandler: r("creator_demographics.read") }, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    const row = await d.db.withSystem(async (tx) => {
      const [x] = await tx.execute<{ proof_storage_key: string | null; proof_content_type: string | null }>(sql`select proof_storage_key, proof_content_type from creator.demographics where id = ${id}`);
      if (x?.proof_storage_key) await audit(tx, req, "creator_demographics.proof.read", "creator_demographics", id, {});
      return x;
    });
    return sendImage(d, reply, row?.proof_storage_key ?? null, row?.proof_content_type ?? null);
  });

  app.post("/admin/v1/creator-demographics/:id/decision", { preHandler: r("creator_demographics.decide") }, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    const body = parseInput(staffDemographicsDecisionSchema, req.body);
    await d.db.withSystem(async (tx) => {
      const [row] = await tx.execute<{ id: string }>(sql`
        update creator.demographics set status = ${body.decision === "verify" ? "verified" : "rejected"}, reviewed_by_staff_id = ${staffOf(req).staffId}, reviewed_at = now(), review_note = ${body.note}
        where id = ${id} and status = 'pending_verification' returning id`);
      if (!row) throw new AppError("CONFLICT", "These numbers are not waiting for a check.");
      await audit(tx, req, `creator_demographics.${body.decision}`, "creator_demographics", id, { note: body.note });
    });
    return reply.send({ ok: true });
  });

  app.get("/admin/v1/conduct/leakage", { preHandler: r("conduct.leakage.read") }, async (_req, reply) => {
    const rows = await d.db.withSystem((tx) => tx.execute<{ id: string; actor: "brand" | "creator"; email: string; context: string; kinds: string[]; masked_excerpt: string; status: "pending_review" | "warning_issued" | "dismissed"; prior: number; created_at: string }>(sql`
      select e.id, e.actor, coalesce(creator.user_email(e.user_id), '') email, e.context, e.kinds, e.masked_excerpt, e.status, (select count(*)::int from platform.conduct_warnings w where w.user_id = e.user_id) prior, e.created_at
      from platform.leakage_events e where e.status = 'pending_review' order by e.created_at desc limit 100`));
    return sendOk(reply, leakageListSchema, { events: rows.map((x) => ({ id: x.id, actor: x.actor, email: x.email, context: x.context, kinds: x.kinds, excerpt: x.masked_excerpt, status: x.status, priorWarnings: x.prior, at: new Date(x.created_at).toISOString() })) });
  });

  /**
   * A warning counts toward the 2026-12-14 Terms rule (two warnings, then permanent suspension). Issuing one never
   * suspends anyone here: the response says when the next step is due and staff act on the account themselves.
   */
  app.post("/admin/v1/conduct/leakage/:id/decision", { preHandler: r("conduct.leakage.decide") }, async (req, reply) => {
    const { id } = parseInput(idParams, req.params);
    const body = parseInput(leakageDecisionSchema, req.body);
    const staffId = staffOf(req).staffId;
    const out = await d.db.withSystem(async (tx) => {
      const [e] = await tx.execute<{ user_id: string }>(sql`
        update platform.leakage_events set status = ${body.decision === "warn" ? "warning_issued" : "dismissed"}, reviewed_by_staff_id = ${staffId}, reviewed_at = now(), review_reason = ${body.reason}
        where id = ${id} and status = 'pending_review' returning user_id`);
      if (!e) throw new AppError("CONFLICT", "This event was already reviewed.");
      let warnings = 0;
      if (body.decision === "warn") {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`conduct:${e.user_id}`}))`);
        const [n] = await tx.execute<{ n: number }>(sql`select coalesce(max(warning_number), 0)::int + 1 n from platform.conduct_warnings where user_id = ${e.user_id}`);
        warnings = n?.n ?? 1;
        await tx.execute(sql`insert into platform.conduct_warnings (user_id, leakage_event_id, warning_number, issued_by_staff_id, reason) values (${e.user_id}, ${id}, ${warnings}, ${staffId}, ${body.reason})`);
      }
      await audit(tx, req, `conduct.leakage.${body.decision}`, "leakage_event", id, { reason: body.reason, warnings });
      return { warnings };
    });
    return reply.send({ ok: true, warnings: out.warnings, suspensionDue: out.warnings > 2 });
  });
}
