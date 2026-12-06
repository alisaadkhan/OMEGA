import { sql } from "drizzle-orm";
import { AppError, type Logger } from "@mushin/core";
import type { Db } from "@mushin/db";
import type { ProviderError } from "@mushin/integrations";
import { providerErrorOf } from "@mushin/integrations";
import type { BillingService } from "../billing/index";
import { getEnrichmentSettings, isVisibleCreator, recordAvailability, type EnrichmentPipeline } from "../creators/index";
import { failJob, notifyFinished, releaseHeld } from "./finish";
import * as repo from "./repository";

type Deps = { db: Db; billing: Pick<BillingService, "engine">; pipeline: Pick<EnrichmentPipeline, "enrich">; logger: Logger; maxAttempts?: number; sleep?: (ms: number) => Promise<void>; waitForOthersMs?: number };

const MESSAGES: Record<ProviderError["reason"], string> = {
  spend_cap: "Fetching new data is paused right now. Please try again later.",
  quota: "YouTube's daily limit was reached. Please try again tomorrow.",
  not_configured: "Fetching creator data isn't set up yet.",
  provider: "We couldn't fetch this profile right now. Please try again later.",
};

const stuckJobsQuery = (minutes: number) => sql`select id, workspace_id from platform.stuck_discovery_jobs(${minutes})`;

/** Worker side of spec §5: runs the pipeline, then commits (in the save transaction) or refunds. */
export function createDiscoveryRunner(deps: Deps) {
  const maxAttempts = deps.maxAttempts ?? 3;
  const engine = deps.billing.engine;

  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  /** Waits (up to `waitForOthersMs`, 3 minutes) while an earlier, still-running job reads the same profile. */
  async function waitForEarlierJob(jobId: string, canonicalUrl: string): Promise<void> {
    const until = Date.now() + (deps.waitForOthersMs ?? 180_000);
    while (Date.now() < until) {
      const [busy] = await deps.db.withSystem((tx) =>
        tx.execute<{ id: string }>(sql`
          select o.id from wp.discovery_jobs o, wp.discovery_jobs me
          where me.id = ${jobId} and o.id <> me.id and o.canonical_url = ${canonicalUrl} and o.status = 'running'
            and o.started_at > now() - interval '10 minutes' and o.started_at < me.started_at
          limit 1`),
      );
      if (!busy) return;
      await sleep(3_000);
    }
  }

  async function run(jobId: string, workspaceId: string): Promise<void> {
    const job = await deps.db.withWorkspace(workspaceId, (tx) => repo.startAttempt(tx, workspaceId, jobId));
    if (!job) return;
    // Profile jobs always carry their profile (CHECK discovery_jobs_shape); live runs have their own runner.
    const { platform, handle, canonicalUrl } = job;
    if (!platform || !handle || !canonicalUrl) throw new Error(`discovery job ${jobId} is not a profile job`);
    const actor = { userId: job.requestedBy, requestId: job.requestId };
    // Owner, 6 Dec: a creator is read once even when several accounts ask at the same time. While an earlier job for the
    // same profile (any account) is still running, this one waits for it, then reuses its fresh data below.
    await waitForEarlierJob(job.id, canonicalUrl);
    try {
      const result = await deps.pipeline.enrich(
        { jobId: job.id, workspaceId, platform, handle, canonicalUrl, requestId: job.requestId },
        {
          onStep: (step) =>
            deps.db.withWorkspace(workspaceId, async (tx) => {
              await repo.setStep(tx, workspaceId, job.id, step);
              // Long jobs keep their credits held: the 15-minute cleanup must not refund a job that is still working.
              if (job.reservationId) await engine.extend(tx, workspaceId, job.reservationId).catch(() => undefined);
            }),
          onSaved: async (tx, saved) => {
            let charged = 0;
            // An uploaded creator (owner, 29 Nov) is linked to the uploader and charged whenever it is found.
            // Only a creator customers may see is linked (security review): a possible minor, a removal request or a
            // trashed creator found by the job is not shown to the uploader and is not charged as an upload.
            const visible = await isVisibleCreator(tx, saved.creatorId);
            const [upload] = visible ? await tx.execute<{ id: string }>(sql`update wp.creator_uploads set creator_id = ${saved.creatorId} where job_id = ${job.id} returning id`) : [];
            // A linked account opened from another creator (owner, 6 Dec) now points at the creator it became.
            if (visible) await tx.execute(sql`update wp.account_opens set target_creator_id = ${saved.creatorId} where job_id = ${job.id}`);
            // Owner, 6 Dec: a creator an upload brought into MUSHIN is the uploader's alone for 90 days.
            if (upload && saved.outcome === "created") await tx.execute(sql`select platform.claim_upload_exclusive(${saved.creatorId}, ${workspaceId})`);
            const blockedUpload = !visible && (await tx.execute(sql`select 1 from wp.creator_uploads where job_id = ${job.id}`)).length > 0;
            // Owner rule 2026-10-14: add-by-link charges only a new creator import. A link that turned out to be a creator
            // MUSHIN already had (found while the job ran) is a duplicate: saved, but its credits come back.
            if (blockedUpload) {
              await releaseHeld(engine, tx, job, "This creator can't be shown");
            } else if (job.kind === "add_by_url" && saved.outcome !== "created" && !upload) {
              await releaseHeld(engine, tx, job, "The creator was already in MUSHIN");
            } else if (job.reservationId) {
              try {
                await engine.commit(tx, workspaceId, job.reservationId, actor);
                charged = job.cost;
              } catch (err) {
                if (!(err instanceof AppError && err.code === "CONFLICT")) throw err;
                deps.logger.warn({ jobId }, "reservation was already released; the data is saved without a charge");
              }
            }
            await repo.finishJob(tx, workspaceId, job.id, { status: "completed", outcome: saved.outcome, creatorId: saved.creatorId, creditsCharged: charged });
            await notifyFinished(tx, job, "completed");
          },
        },
      );
      if (result.kind === "reused") {
        await deps.db.withWorkspace(workspaceId, async (tx) => {
          // Owner, 6 Dec: a refresh that is answered with another account's fresh reading is still a refresh the customer
          // asked for and receives, so it is charged; a link that finds a creator MUSHIN already had stays free.
          let charged = 0;
          if (job.kind === "refresh" && job.reservationId) {
            try {
              await engine.commit(tx, workspaceId, job.reservationId, actor);
              charged = job.cost;
            } catch (err) {
              if (!(err instanceof AppError && err.code === "CONFLICT")) throw err;
            }
          }
          if (!(await repo.finishJob(tx, workspaceId, job.id, { status: "completed", outcome: "reused", creatorId: result.creatorId, creditsCharged: charged }))) return;
          if (charged === 0) await releaseHeld(engine, tx, job, "Fresh data was already available");
          await notifyFinished(tx, job, "completed");
        });
      } else if (result.kind === "unavailable") {
        await failJob(deps, job, result.code, result.message);
      }
    } catch (err) {
      const pe = providerErrorOf(err);
      // Provider errors say for themselves; storage outages (PROVIDER_UNAVAILABLE) and unknown failures are worth retrying,
      // other application errors are not.
      const retryable = pe ? pe.retryable : !(err instanceof AppError) || err.code === "PROVIDER_UNAVAILABLE";
      if (retryable && job.attempts < maxAttempts) throw err; // the queue tries again with backoff
      deps.logger.warn({ err, jobId }, "creator data job failed");
      // A provider failure concludes nothing about the account: a stored profile is only marked temporarily unavailable.
      if (job.canonicalUrl) {
        const url = job.canonicalUrl;
        await deps.db.withSystem((tx) => recordAvailability(tx, { canonicalUrl: url, observed: "provider_error", source: "refresh_job", reason: `Refresh failed: ${pe?.reason ?? "provider error"}`.slice(0, 300), now: new Date() }));
      }
      await failJob(deps, job, "PROVIDER_UNAVAILABLE", MESSAGES[pe?.reason ?? "provider"]);
    }
  }

  /** Jobs still open after `stuck_job_minutes` (a crashed worker) are failed; their credits come back. */
  async function sweepStuck(): Promise<number> {
    const settings = await deps.db.withSystem((tx) => getEnrichmentSettings(tx));
    const stuck = await deps.db.withSystem((tx) => tx.execute<{ id: string; workspace_id: string }>(stuckJobsQuery(settings.stuckJobMinutes)));
    let n = 0;
    for (const s of stuck) {
      const job = await deps.db.withWorkspace(s.workspace_id, (tx) => repo.getJob(tx, s.workspace_id, s.id));
      if (!job) continue;
      await failJob(deps, job, "TIMED_OUT", "This took too long and was stopped. Your credits were returned.");
      n += 1;
    }
    return n;
  }

  return { run, sweepStuck };
}

export type DiscoveryRunner = ReturnType<typeof createDiscoveryRunner>;
