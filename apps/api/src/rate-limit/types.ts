import { AppError } from "@mushin/core";
import type { SystemTx } from "@mushin/db";

export type Bucket = { limit: number; windowSeconds: number };
export type RateLimitBuckets = { ip: Bucket; user: Bucket; auth: Bucket; ai: Bucket; lookup: Bucket; jobs: Bucket; workspaceJobs: Bucket; callback: Bucket; claim: Bucket; verify: Bucket };
export type BucketName = keyof RateLimitBuckets;
export type LimitResult = { allowed: boolean; retryAfterSeconds: number };

export interface RateLimiter {
  limit(bucket: BucketName, key: string): Promise<LimitResult>;
  /**
   * Counts the hit on a transaction the caller already holds. A check made inside an open transaction must use this:
   * `limit` takes a second pooled connection, so as many simultaneous callers as the pool has connections each hold one
   * and wait for another, and the API stops answering (load test, 29 Dec). Limiters that need no connection omit it.
   */
  limitIn?(tx: SystemTx, bucket: BucketName, key: string): Promise<LimitResult>;
}

export function bucketsFromConfig(c: { windowMs: number; maxRequests: number }): RateLimitBuckets {
  const windowSeconds = Math.max(1, Math.ceil(c.windowMs / 1000));
  return {
    ip: { limit: c.maxRequests, windowSeconds },
    user: { limit: c.maxRequests, windowSeconds },
    // Staff sign-in, code and refresh routes: 5 per minute per IP (pre-deploy check 2026-10-28; was 10), on top of the
    // per-account 15-minute lockout. Customer sign-in, sign-up and reset are Supabase Auth's limits (dashboard).
    auth: { limit: 5, windowSeconds: 60 },
    // AI calls are free to users but cost MUSHIN money (spec §4.1).
    ai: { limit: 20, windowSeconds: 60 },
    // The free creator lookup (name or link → up to 8 cards) per user: enough for typing, too few to page the catalogue
    // out without paying for searches (security hardening 2026-11-03).
    lookup: { limit: 30, windowSeconds: 60 },
    // Each job spends real money on Apify (spec §3.3): 20 starts per hour per user.
    jobs: { limit: 20, windowSeconds: 3600 },
    // The same paid starts counted for the whole workspace, so many members cannot multiply the spend (RATE-002).
    workspaceJobs: { limit: 100, windowSeconds: 3600 },
    // The public trial callback form (no sign-in): a few honest retries per address, not a spam channel.
    callback: { limit: 5, windowSeconds: 3600 },
    // Creator claims (Stage 2): starting a claim or opening a claim link, counted per person, per IP and per social
    // account ("user:", "ip:", "profile:" keys), so guessing links or flooding one creator with claims stops early.
    claim: { limit: 10, windowSeconds: 3600 },
    // Verification checks that read a page or a code (bio code, link hub, DM code, screenshot): per person.
    verify: { limit: 20, windowSeconds: 3600 },
  };
}

/** A paid job start counts against the user and against the workspace; the first exhausted limit refuses it. */
export async function limitPaidStart(limiter: RateLimiter, ctx: { userId: string; workspaceId: string }): Promise<void> {
  for (const [bucket, key] of [["jobs", ctx.userId], ["workspaceJobs", ctx.workspaceId]] as const) {
    const r = await limiter.limit(bucket, key);
    if (!r.allowed) throw rateLimitError(r.retryAfterSeconds);
  }
}

export function rateLimitError(retryAfterSeconds: number): AppError {
  return new AppError("RATE_LIMITED", "Too many requests. Please slow down.", { retryAfterSeconds });
}
