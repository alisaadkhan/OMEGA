import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  contactFeedbackResultSchema,
  contactFeedbackSchema,
  creatorUploadPreviewRequestSchema,
  creatorUploadPreviewSchema,
  creatorUploadRequestSchema,
  creatorUploadResultSchema,
  myUploadsSchema,
  searchFiltersSchema,
  type MyUploads,
  type UploadLine,
} from "@mushin/contracts";
import { z } from "zod";
import { AppError, type TenantContext } from "@mushin/core";
import { writeOutbox, type Db, type TenantTx } from "@mushin/db";
import { tenantOf } from "../../auth/customer-guard";
import type { Guards } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import { rateLimitError, type RateLimiter } from "../../rate-limit/types";
import type { BillingService } from "../billing/index";
import { takeAllowance } from "../billing/index";
import { findProfileByUrl, isVisibleCreator, normalizeProfileUrl, rankCards, suppressedUrls, type CreatorPlatform } from "../creators/index";
import * as repo from "./repository";
import type { AccountOpener } from "./accounts";

type Platform = CreatorPlatform;
/** Rows written when a customer opens a creator's other account (accounts.ts): opened, not uploaded (owner, 7 Dec). */
export const LINKED = "linked account";
const PROFILE: Record<Platform, (h: string) => string> = {
  instagram: (h) => `https://instagram.com/${h}`,
  tiktok: (h) => `https://tiktok.com/@${h}`,
  youtube: (h) => `https://youtube.com/@${h}`,
};

/** One line of the file: a profile link, or a username read on the chosen platform. Only the first cell of a CSV row counts. */
export function readLine(raw: string, platform: Platform): { platform: Platform; canonicalUrl: string; handle: string } | null {
  const cell = (raw.split(/[,;\t]/)[0] ?? "").trim().replace(/^["']|["']$/g, "");
  if (!cell) return null;
  const looksLikeLink = /[./]/.test(cell.replace(/^@/, "")) && /(instagram|tiktok|youtube)\./i.test(cell);
  const n = looksLikeLink ? normalizeProfileUrl(cell) : /^@?[A-Za-z0-9._-]{1,100}$/.test(cell) ? normalizeProfileUrl(PROFILE[platform](cell.replace(/^@/, "").toLowerCase())) : null;
  if (!n) return null;
  return { ...n, handle: (n.canonicalUrl.split("/").pop() ?? "").replace(/^@/, "") };
}

/** A line as the customer sees it (the server-only fields dropped). */
const publicLine = (r: UploadLine & { canonicalUrl: string | null; known: string | null }): UploadLine => ({ input: r.input, platform: r.platform, handle: r.handle, status: r.status, creatorId: r.creatorId });

export type UploadDeps = { db: Db; billing: Pick<BillingService, "engine">; workerAvailable?: () => Promise<boolean> };

export function createUploadService(deps: UploadDeps) {
  const tenant = (ctx: TenantContext) => ({ userId: ctx.userId, workspaceId: ctx.workspaceId });
  const priceOf = async (tx: TenantTx) => (await deps.billing.engine.costs(tx, ["upload_creator"]))["upload_creator"] ?? 200;

  /** What each line is, before anything is charged. */
  async function classify(tx: TenantTx, lines: string[], platform: Platform) {
    const seen = new Set<string>();
    const out: (UploadLine & { canonicalUrl: string | null; known: string | null })[] = [];
    const parsed = lines.map((l) => ({ input: l, p: readLine(l, platform) }));
    const blocked = await suppressedUrls(tx, parsed.flatMap((x) => (x.p ? [x.p.canonicalUrl] : [])));
    for (const { input, p } of parsed) {
      if (!p) { out.push({ input, platform: null, handle: null, status: "invalid", creatorId: null, canonicalUrl: null, known: null }); continue; }
      const base = { input, platform: p.platform, handle: p.handle, creatorId: null, canonicalUrl: p.canonicalUrl };
      if (seen.has(p.canonicalUrl)) { out.push({ ...base, status: "repeat", known: null }); continue; }
      seen.add(p.canonicalUrl);
      if (blocked.has(p.canonicalUrl)) { out.push({ ...base, status: "blocked", known: null }); continue; }
      const known = await findProfileByUrl(tx, p.canonicalUrl);
      // Creators kept from customers (possible minors, removal requested, trashed) are never added this way.
      if (known && !(await isVisibleCreator(tx, known.creatorId))) { out.push({ ...base, status: "blocked", known: null }); continue; }
      out.push({ ...base, status: "ready", known: known?.creatorId ?? null });
    }
    return out;
  }

  async function preview(ctx: TenantContext, body: { lines: string[]; platform: Platform }) {
    return deps.db.withTenant(tenant(ctx), async (tx) => {
      const rows = await classify(tx, body.lines, body.platform);
      return { rows: rows.map(publicLine), costEach: await priceOf(tx), ready: rows.filter((r) => r.status === "ready").length };
    });
  }

  /**
   * Charges each creator found: one MUSHIN already has is charged and added at once; a new one is held while MUSHIN fetches
   * and checks it (the worker), charged when it is saved and returned if it cannot be found. Without the worker, new
   * creators are not started and nothing is held for them.
   */
  async function upload(ctx: TenantContext, body: { lines: string[]; platform: Platform; confirmedCostEach: number }) {
    const workerUp = deps.workerAvailable ? await deps.workerAvailable() : true;
    return deps.db.withTenant(tenant(ctx), async (tx) => {
      const price = await priceOf(tx);
      if (body.confirmedCostEach !== price) throw new AppError("CONFLICT", `The price is now ${price} credits per creator. Check it and upload again.`, { reason: "price_changed", costEach: price });
      const rows = await classify(tx, body.lines, body.platform);
      let charged = 0;
      let held = 0;
      const actor = { userId: ctx.userId, requestId: ctx.requestId };
      for (const r of rows) {
        if (r.status !== "ready" || !r.canonicalUrl || !r.platform || !r.handle) continue;
        const [had] = await tx.execute<{ id: string; creator_id: string | null; job_id: string | null }>(sql`
          select id, creator_id, job_id from wp.creator_uploads where workspace_id = ${ctx.workspaceId} and canonical_url = ${r.canonicalUrl}`);
        // Uploaded before: shown already (or still being fetched), never charged twice.
        if (had) { r.status = had.creator_id ? "added" : "fetching"; r.creatorId = had.creator_id; continue; }
        if (r.known) {
          await takeAllowance(tx, ctx.workspaceId, "uploadLimit", new Date());
          const id = randomUUID();
          await deps.billing.engine.spendInstant(tx, ctx.workspaceId, { action: "upload_creator", confirmedCost: price, refType: "creator_upload", refId: id }, actor);
          await tx.execute(sql`insert into wp.creator_uploads (id, workspace_id, created_by, input, platform, canonical_url, creator_id)
            values (${id}, ${ctx.workspaceId}, ${ctx.userId}, ${r.input.slice(0, 300)}, ${r.platform}, ${r.canonicalUrl}, ${r.known})`);
          charged += price;
          r.status = "added";
          r.creatorId = r.known;
          continue;
        }
        if (!workerUp) { r.status = "unavailable"; continue; }
        // A job already fetching this creator for another reason was priced differently: never piggyback on it
        // (security review, 29 Nov); the line is tried again once that job ends, and nothing is held for it now.
        if (await repo.openJobFor(tx, ctx.workspaceId, r.canonicalUrl)) { r.status = "unavailable"; continue; }
        const jobId = randomUUID();
        {
          // The trial allows two private uploads (owner's plan table, 7 Dec); paid plans are unlimited.
          await takeAllowance(tx, ctx.workspaceId, "uploadLimit", new Date());
          const hold = await deps.billing.engine.reserve(tx, ctx.workspaceId, { action: "upload_creator", confirmedCost: price, refType: "discovery_job", refId: jobId }, actor);
          await repo.insertJob(tx, {
            id: jobId,
            workspaceId: ctx.workspaceId,
            kind: "add_by_url",
            requestedBy: ctx.userId,
            inputUrl: r.input.slice(0, 500),
            platform: r.platform,
            handle: r.handle,
            canonicalUrl: r.canonicalUrl,
            creatorId: null,
            reservationId: hold.reservationId,
            cost: hold.amount,
            requestId: ctx.requestId,
          });
          await writeOutbox(tx, { eventType: "discovery.requested", aggregateType: "discovery_job", aggregateId: jobId, workspaceId: ctx.workspaceId, payload: { jobId }, requestId: ctx.requestId });
          held += hold.amount;
        }
        await tx.execute(sql`insert into wp.creator_uploads (workspace_id, created_by, input, platform, canonical_url, job_id)
          values (${ctx.workspaceId}, ${ctx.userId}, ${r.input.slice(0, 300)}, ${r.platform}, ${r.canonicalUrl}, ${jobId})`);
        r.status = "fetching";
      }
      return { rows: rows.map(publicLine), creditsCharged: charged, creditsHeld: held };
    });
  }

  async function mine(ctx: TenantContext): Promise<MyUploads> {
    return deps.db.withTenant(tenant(ctx), async (tx) => {
      const creators = await tx.execute<MyUploads["creators"][number]>(sql`
        select c.id, c.display_name "displayName", c.primary_handle handle, c.primary_platform platform, c.avatar_url "avatarUrl",
          to_char(u.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') "addedAt",
          platform.creator_is_search_eligible(c.id) "inSearch",
          -- Why it is not in general search yet (1 Jan): the search gate's own conditions, one code each.
          array_remove(array[
            case when not coalesce((platform.creator_contact_summary(c.id)->>'hasEmail')::boolean, false) then 'email' end,
            case when nullif(btrim(c.niche_main), '') is null or lower(btrim(c.niche_main)) = 'unknown' then 'niche' end,
            case when not ((nullif(btrim(c.country), '') is not null and lower(btrim(c.country)) <> 'unknown' and c.country_source is not null)
              or exists (select 1 from gcp.creator_profiles lp where lp.creator_id = c.id and nullif(btrim(lp.country), '') is not null and lower(btrim(lp.country)) <> 'unknown' and lp.country_status in ('pakistan', 'foreign'))) then 'location' end,
            case when c.account_type is distinct from 'INDIVIDUAL_CREATOR' or c.account_type_confidence not in ('medium', 'high') or c.account_type_confidence is null
              or (c.organisation_category is not null and c.organisation_override_by_staff_id is null) then 'account_type' end,
            case when not exists (select 1 from gcp.creator_profiles fp where fp.creator_id = c.id and fp.followers > 0) then 'followers' end
          ], null) "notInSearch"
        from wp.creator_uploads u join gcp.creators c on c.id = u.creator_id
        where c.status = 'active' and not (c.is_minor and c.minor_override_by_staff_id is null) and u.input <> ${LINKED}
        order by u.created_at desc limit 200`);
      const fetching = await tx.execute<{ input: string; platform: Platform; status: "fetching" | "failed" }>(sql`
        select u.input, u.platform, case when j.status in ('failed', 'completed') then 'failed' else 'fetching' end status
        from wp.creator_uploads u left join wp.discovery_jobs j on j.id = u.job_id
        where u.creator_id is null and u.job_id is not null and u.input <> ${LINKED} order by u.created_at desc limit 100`);
      // Same cards as Search, in upload order (a creator uploaded twice shows once).
      const ids = [...new Set(creators.map((c) => c.id))];
      const byId = new Map((await rankCards(tx, ids, searchFiltersSchema.parse({}), new Date())).map((c) => [c.id, c]));
      const cards = ids.flatMap((id) => byId.get(id) ?? []);
      return { creators: [...creators], fetching: [...fetching], cards };
    });
  }

  /** "Was this contact right?" Yes confirms the contacts this account revealed; no sends the creator to staff. */
  async function contactFeedback(ctx: TenantContext, creatorId: string, correct: boolean) {
    return deps.db.withTenant(tenant(ctx), async (tx) => {
      const [revealed] = await tx.execute<{ ok: boolean }>(sql`select exists (select 1 from wp.contact_reveals where creator_id = ${creatorId}) ok`);
      if (!revealed?.ok) throw new AppError("NOT_FOUND", "Reveal this creator's contact first.");
      await tx.execute(sql`insert into wp.contact_feedback (workspace_id, creator_id, correct, created_by) values (${ctx.workspaceId}, ${creatorId}, ${correct}, ${ctx.userId})
        on conflict (workspace_id, creator_id) do update set correct = excluded.correct, created_by = excluded.created_by, created_at = now(), resolved_at = null`);
      const [done] = correct ? await tx.execute<{ n: number }>(sql`select platform.confirm_revealed_contacts(${creatorId}) n`) : [{ n: 0 }];
      return { correct, confirmed: done?.n ?? 0 };
    });
  }

  return { preview, upload, mine, contactFeedback };
}
export type UploadService = ReturnType<typeof createUploadService>;

export function registerUploadRoutes(app: FastifyInstance, guards: Guards, service: UploadService, limiter: RateLimiter, opener?: AccountOpener) {
  const paid = async (ctx: TenantContext) => {
    const r = await limiter.limit("jobs", ctx.userId);
    if (!r.allowed) throw rateLimitError(r.retryAfterSeconds);
  };
  app.post("/v1/creators/uploads/preview", { preHandler: guards.customer, bodyLimit: 96 * 1024 }, async (req, reply) =>
    sendOk(reply, creatorUploadPreviewSchema, await service.preview(tenantOf(req), parseInput(creatorUploadPreviewRequestSchema, req.body))),
  );
  app.post("/v1/creators/uploads", { preHandler: [guards.customer, guards.idempotent], bodyLimit: 96 * 1024 }, async (req, reply) => {
    const ctx = tenantOf(req);
    await paid(ctx);
    return sendOk(reply, creatorUploadResultSchema, await service.upload(ctx, parseInput(creatorUploadRequestSchema, req.body)), 201);
  });
  // Owner, 6 Dec: a creator's other Instagram, TikTok or YouTube account, opened in its own card for a price by size.
  if (opener) {
    app.post("/v1/creators/:id/accounts/:platform/open", { preHandler: [guards.customer, guards.idempotent] }, async (req, reply) => {
      const { id, platform } = parseInput(z.object({ id: z.uuid(), platform: z.enum(["instagram", "tiktok", "youtube"]) }), req.params);
      const { confirmedCost } = parseInput(z.object({ confirmedCost: z.number().int().min(0) }), req.body);
      const ctx = tenantOf(req);
      await paid(ctx);
      return sendOk(reply, z.object({ status: z.enum(["opened", "reading", "unavailable"]), creatorId: z.uuid().nullable(), charged: z.number().int() }), await opener.open(ctx, id, platform, confirmedCost));
    });
  }
  app.get("/v1/creators/uploads", { preHandler: guards.customer }, async (req, reply) => sendOk(reply, myUploadsSchema, await service.mine(tenantOf(req))));
  app.post("/v1/creators/:id/contact-feedback", { preHandler: guards.customer }, async (req, reply) => {
    const { id } = parseInput(z.object({ id: z.uuid() }), req.params);
    return sendOk(reply, contactFeedbackResultSchema, await service.contactFeedback(tenantOf(req), id, parseInput(contactFeedbackSchema, req.body).correct));
  });
}
