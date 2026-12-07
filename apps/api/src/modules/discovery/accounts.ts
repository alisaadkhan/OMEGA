import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { accountOpenAction } from "@mushin/contracts";
import { AppError, type TenantContext } from "@mushin/core";
import { writeOutbox, type Db } from "@mushin/db";
import type { BillingService } from "../billing/index";
import { findProfileByUrl, isVisibleCreator, lockedForWorkspace, normalizeProfileUrl, suppressedUrls } from "../creators/index";
import * as repo from "./repository";

type Platform = "instagram" | "tiktok" | "youtube";
export type OpenAccountResult = { status: "opened" | "reading" | "unavailable"; creatorId: string | null; charged: number };

/**
 * Opening a creator's other account (owner, 6 Dec). Priced by the creator's size (100 / 200 / 300 credits), charged once
 * per account and other account. An account MUSHIN has read already opens at once; one known only from the creator's
 * links is read like an upload (held, charged when saved, returned if it cannot be read) and shown to the payer
 * whatever the catalogue rules say, like an upload. The link itself is never sent to the customer.
 */
export function createAccountOpener(deps: { db: Db; billing: Pick<BillingService, "engine">; workerAvailable?: () => Promise<boolean> }) {
  return {
    async open(ctx: TenantContext, creatorId: string, platform: Platform, confirmedCost: number): Promise<OpenAccountResult> {
      const workerUp = deps.workerAvailable ? await deps.workerAvailable() : true;
      return deps.db.withTenant({ userId: ctx.userId, workspaceId: ctx.workspaceId }, async (tx) => {
        // The same gate as opening the profile (security review): hidden creators, and creators locked by the Pakistan-only
        // rule for a workspace that does not hold them, answer like an unknown id.
        if (!(await isVisibleCreator(tx, creatorId)) || (await lockedForWorkspace(tx, creatorId, new Date()))) throw new AppError("NOT_FOUND", "Creator not found");
        const [c] = await tx.execute<{ primary_platform: string; is_minor: boolean; minor_override_by_staff_id: string | null }>(sql`select primary_platform, is_minor, minor_override_by_staff_id from gcp.creators where id = ${creatorId}`);
        if (!c || c.primary_platform === platform) throw new AppError("VALIDATION_FAILED", "This is the account you are viewing.");
        const [done] = await tx.execute<{ target_creator_id: string | null; job_id: string | null }>(sql`select target_creator_id, job_id from wp.account_opens where workspace_id = ${ctx.workspaceId} and creator_id = ${creatorId} and platform = ${platform}`);
        if (done && (done.target_creator_id || !done.job_id)) return { status: "opened", creatorId: done.target_creator_id ?? creatorId, charged: 0 };
        if (done?.job_id) {
          // Audit 7 Dec: a reading that finished is resolved here, so the account never stays "Reading…" for ever.
          const [job] = await tx.execute<{ status: string; creator_id: string | null; paid: boolean }>(sql`
            select j.status, j.creator_id, coalesce(r.status = 'committed', false) paid
            from wp.discovery_jobs j left join wp.credit_reservations r on r.id = j.reservation_id where j.id = ${done.job_id}`);
          // Linked only like the worker links it (security review 7 Dec): paid for, visible to this account, not locked.
          const usable = !!job?.creator_id && job.status === "completed" && job.paid && (await isVisibleCreator(tx, job.creator_id)) && !(await lockedForWorkspace(tx, job.creator_id, new Date()));
          if (usable && job?.creator_id) {
            await tx.execute(sql`update wp.account_opens set target_creator_id = ${job.creator_id} where workspace_id = ${ctx.workspaceId} and creator_id = ${creatorId} and platform = ${platform}`);
            return { status: "opened", creatorId: job.creator_id, charged: 0 };
          }
          if (job && !["failed", "completed"].includes(job.status)) return { status: "reading", creatorId, charged: 0 };
          // It could not be read (its hold was returned): forget the attempt so the customer can try again later.
          await tx.execute(sql`delete from wp.account_opens where workspace_id = ${ctx.workspaceId} and creator_id = ${creatorId} and platform = ${platform}`);
          return { status: "unavailable", creatorId: null, charged: 0 };
        }
        const profiles = await tx.execute<{ platform: string; followers: number | null }>(sql`select platform, followers from gcp.creator_profiles where creator_id = ${creatorId}`);
        const action = accountOpenAction(Math.max(0, ...profiles.map((p) => Number(p.followers ?? 0))));
        const price = (await deps.billing.engine.costs(tx, [action]))[action] ?? 0;
        if (confirmedCost !== price) throw new AppError("CONFLICT", `Opening this account costs ${price} credits. Check the price and try again.`, { reason: "price_changed", cost: price });
        const actor = { userId: ctx.userId, requestId: ctx.requestId };
        const id = randomUUID();
        // Read already: part of this creator, opened at once.
        if (profiles.some((p) => p.platform === platform)) {
          await deps.billing.engine.spendInstant(tx, ctx.workspaceId, { action, confirmedCost: price, refType: "account_open", refId: id }, actor);
          await tx.execute(sql`insert into wp.account_opens (id, workspace_id, creator_id, platform, target_creator_id, credits, created_by) values (${id}, ${ctx.workspaceId}, ${creatorId}, ${platform}, ${creatorId}, ${price}, ${ctx.userId})`);
          return { status: "opened", creatorId, charged: price };
        }
        if (c.is_minor && !c.minor_override_by_staff_id) throw new AppError("NOT_FOUND", "Creator not found");
        const [link] = await tx.execute<{ url: string }>(sql`select url from gcp.creator_links where creator_id = ${creatorId} and platform = ${platform} order by first_seen_at limit 1`);
        const n = link ? normalizeProfileUrl(link.url) : null;
        if (!n || n.platform !== platform) throw new AppError("NOT_FOUND", "MUSHIN does not know this creator's account on that platform.");
        // As an upload (security review): a link under a removal request, or a creator kept from customers, is never opened.
        if ((await suppressedUrls(tx, [n.canonicalUrl])).size > 0) throw new AppError("NOT_FOUND", "This account can't be opened.");
        // Already in MUSHIN as its own creator: opened at once and shown to this account like an upload.
        const known = await findProfileByUrl(tx, n.canonicalUrl);
        if (known && (!(await isVisibleCreator(tx, known.creatorId)) || (await lockedForWorkspace(tx, known.creatorId, new Date())))) throw new AppError("NOT_FOUND", "This account can't be opened.");
        if (known) {
          await deps.billing.engine.spendInstant(tx, ctx.workspaceId, { action, confirmedCost: price, refType: "account_open", refId: id }, actor);
          await tx.execute(sql`insert into wp.creator_uploads (workspace_id, created_by, input, platform, canonical_url, creator_id) values (${ctx.workspaceId}, ${ctx.userId}, ${"linked account"}, ${platform}, ${n.canonicalUrl}, ${known.creatorId}) on conflict do nothing`);
          await tx.execute(sql`insert into wp.account_opens (id, workspace_id, creator_id, platform, target_creator_id, credits, created_by) values (${id}, ${ctx.workspaceId}, ${creatorId}, ${platform}, ${known.creatorId}, ${price}, ${ctx.userId})`);
          return { status: "opened", creatorId: known.creatorId, charged: price };
        }
        // New to MUSHIN: read now (held, charged when saved), as an upload.
        if (!workerUp) return { status: "unavailable", creatorId: null, charged: 0 };
        if (await repo.openJobFor(tx, ctx.workspaceId, n.canonicalUrl)) return { status: "unavailable", creatorId: null, charged: 0 };
        const jobId = randomUUID();
        const hold = await deps.billing.engine.reserve(tx, ctx.workspaceId, { action, confirmedCost: price, refType: "discovery_job", refId: jobId }, actor);
        const handle = (n.canonicalUrl.split("/").pop() ?? "").replace(/^@/, "");
        await repo.insertJob(tx, { id: jobId, workspaceId: ctx.workspaceId, kind: "add_by_url", requestedBy: ctx.userId, inputUrl: n.canonicalUrl, platform, handle, canonicalUrl: n.canonicalUrl, creatorId: null, reservationId: hold.reservationId, cost: hold.amount, requestId: ctx.requestId });
        await writeOutbox(tx, { eventType: "discovery.requested", aggregateType: "discovery_job", aggregateId: jobId, workspaceId: ctx.workspaceId, payload: { jobId }, requestId: ctx.requestId });
        await tx.execute(sql`insert into wp.creator_uploads (workspace_id, created_by, input, platform, canonical_url, job_id) values (${ctx.workspaceId}, ${ctx.userId}, ${"linked account"}, ${platform}, ${n.canonicalUrl}, ${jobId})`);
        await tx.execute(sql`insert into wp.account_opens (id, workspace_id, creator_id, platform, job_id, credits, created_by) values (${id}, ${ctx.workspaceId}, ${creatorId}, ${platform}, ${jobId}, ${price}, ${ctx.userId})`);
        return { status: "reading", creatorId: null, charged: 0 };
      });
    },
  };
}
export type AccountOpener = ReturnType<typeof createAccountOpener>;
