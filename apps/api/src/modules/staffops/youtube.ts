import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Db } from "@mushin/db";
import { AppError } from "@mushin/core";
import type { RefreshKnown } from "../creators/youtube-refresh";
import type { PreHandler } from "../../http/types";
import { parseInput, sendOk } from "../../http/validate";
import { recordStaffAudit, type StaffAction, type StaffPrincipal } from "../staff/index";

/**
 * YouTube Creators (owner, 6 Dec; replaces Live Scans): every YouTube channel on YouTube's 30-day data clock. A channel
 * read 20+ days ago is due for its automatic refresh, 27+ days is close to the limit, and at 30 days its YouTube data is
 * cleared until it is read again. Shows who last refreshed it and why a refresh failed. Figures are read, never estimated.
 */
export const DUE_DAY = 20;
export const WARN_DAY = 27;
export const LIMIT_DAY = 30;
/** Staff "Refresh now" per staff member per day: each costs YouTube quota (a few units of the 10,000 daily). */
export const STAFF_REFRESH_DAILY_LIMIT = 50;
const STATES = ["fresh", "due", "approaching", "failing", "cleared"] as const;
type State = (typeof STATES)[number];

const channelSchema = z.object({
  creatorId: z.uuid(),
  name: z.string(),
  handle: z.string(),
  avatarUrl: z.string().nullable(),
  subscribers: z.number().nullable(),
  inSearch: z.boolean(),
  lastReadAt: z.string().nullable(),
  day: z.number().int(),
  clearsAt: z.string(),
  state: z.enum(STATES),
  lastRefresh: z.object({ at: z.string(), status: z.string(), by: z.string(), account: z.string().nullable(), reason: z.string().nullable(), staff: z.boolean() }).nullable(),
});
export const youtubeChannelsSchema = z.object({
  channels: z.array(channelSchema),
  total: z.number().int(),
  counts: z.record(z.enum(STATES), z.number().int()),
  refreshedToday: z.object({ customers: z.number().int(), automatic: z.number().int(), staff: z.number().int() }),
  /** Whether this server can refresh now (YouTube API calls on, with a key). */
  canRefresh: z.boolean(),
  quotaUnitsToday: z.number(),
});
export const youtubeHistorySchema = z.object({
  events: z.array(z.object({ at: z.string(), kind: z.enum(["refresh", "staff_refresh", "lifecycle"]), status: z.string(), by: z.string(), account: z.string().nullable(), reason: z.string().nullable(), credits: z.number().int().nullable() })),
});

/** The clock state of one channel (exported for tests). */
export function clockState(o: { day: number; cleared: boolean; lastFailedAfterRead: boolean }): State {
  if (o.cleared || o.day >= LIMIT_DAY) return "cleared";
  if (o.lastFailedAfterRead) return "failing";
  if (o.day >= WARN_DAY) return "approaching";
  if (o.day >= DUE_DAY) return "due";
  return "fresh";
}

type StaffRefresh = { at: string; by: string; ok: boolean; reason: string | null };

/** Staff refreshes (audit log), newest first per channel. */
async function staffRefreshes(db: Db, creatorId?: string): Promise<Map<string, StaffRefresh[]>> {
  const rows = await db.withSystem((tx) =>
    tx.execute<{ target_id: string; created_at: string; name: string | null; email: string | null; ok: boolean; reason: string | null }>(sql`
      select a.target_id, a.created_at, s.name, s.email, coalesce((a.metadata->>'ok')::boolean, true) ok, a.metadata->>'reason' reason
      from staff.audit_log a left join staff.staff_users s on s.id = a.staff_id
      where a.action = 'youtube.channel.refreshed' and a.created_at > now() - interval '60 days'
        ${creatorId ? sql`and a.target_id = ${creatorId}` : sql``}
      order by a.created_at desc limit 2000`),
  );
  const out = new Map<string, StaffRefresh[]>();
  for (const r of rows) {
    const list = out.get(r.target_id) ?? [];
    list.push({ at: new Date(r.created_at).toISOString(), by: r.name ?? r.email ?? "Staff", ok: r.ok, reason: r.reason });
    out.set(r.target_id, list);
  }
  return out;
}

export function registerYoutubeRoutes(app: FastifyInstance, o: {
  db: Db;
  r: (a: StaffAction) => PreHandler;
  staffOf: (req: FastifyRequest) => StaffPrincipal;
  /** Builds the YouTube-API-only refresher; null when YouTube API calls are off or there is no key. */
  refresher?: (() => Promise<RefreshKnown>) | null;
  reindex?: (ids: string[]) => Promise<unknown>;
}) {
  app.get("/admin/v1/youtube/channels", { preHandler: o.r("ops.youtube.read") }, async (req, reply) => {
    const q = parseInput(z.object({ state: z.enum(STATES).optional(), inSearch: z.enum(["yes", "no"]).optional(), q: z.string().trim().max(80).default(""), sort: z.enum(["limit", "subscribers", "recent"]).default("limit"), offset: z.coerce.number().int().min(0).default(0) }), req.query);
    type Job = { at: string; status: string; error_message: string | null; account: string | null; email: string | null };
    const [base, lastJobs] = await o.db.withSystem(async (tx) => [
      await tx.execute<{ creator_id: string; name: string; handle: string; avatar_url: string | null; followers: string | null; last_scraped_at: string | null; created_at: string; eligible: boolean | null }>(sql`
        select p.creator_id, c.display_name name, p.handle, c.avatar_url, p.followers, p.last_scraped_at, p.created_at, d.eligible
        from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id left join gcp.creator_search_documents d on d.creator_id = c.id
        where p.platform = 'youtube' and c.status = 'active'`),
      ((await tx.execute<{ v: Record<string, Job> }>(sql`select platform.staff_youtube_last_refresh() v`))[0]?.v ?? {}) as Record<string, Job>,
    ] as const);
    const rows = base.map((r) => ({ ...r, job: lastJobs[r.creator_id] ?? null }));
    const byStaff = await staffRefreshes(o.db);
    const now = Date.now();
    const all = rows.map((r) => {
      const readAt = r.last_scraped_at ? new Date(r.last_scraped_at) : null;
      const base = readAt ?? new Date(r.created_at);
      const day = Math.max(0, Math.floor((now - base.getTime()) / 86_400_000));
      const failedAfterRead = !!r.job && r.job.status === "failed" && (!readAt || new Date(r.job.at) > readAt);
      // Automatic and catalogue refreshes leave no job: a reading newer than the last job was one of those.
      const auto = readAt && (!r.job || new Date(r.job.at) < readAt);
      // A staff "Refresh now" is the newest event when it is later than the last customer job.
      const staffLast = byStaff.get(r.creator_id)?.[0];
      const staffWins = !!staffLast && (!r.job || new Date(r.job.at) <= new Date(staffLast.at));
      return {
        creatorId: r.creator_id,
        name: r.name,
        handle: r.handle,
        avatarUrl: r.avatar_url,
        subscribers: r.followers === null ? null : Number(r.followers),
        inSearch: !!r.eligible,
        lastReadAt: readAt?.toISOString() ?? null,
        day,
        clearsAt: new Date(base.getTime() + LIMIT_DAY * 86_400_000).toISOString(),
        state: clockState({ day, cleared: r.followers === null && !!readAt && day >= LIMIT_DAY, lastFailedAfterRead: failedAfterRead }),
        lastRefresh: staffWins && staffLast && (!readAt || new Date(staffLast.at).getTime() >= readAt.getTime() - 60_000)
          ? { at: staffLast.at, status: staffLast.ok ? "completed" : "failed", by: staffLast.by, account: null, reason: staffLast.ok ? null : staffLast.reason, staff: true }
          : auto
          ? { at: readAt.toISOString(), status: "completed", by: "Automatic or catalogue refresh", account: null, reason: null, staff: false }
          : r.job
            ? { at: new Date(r.job.at).toISOString(), status: r.job.status, by: r.job.email ?? "Customer", account: r.job.account, reason: r.job.status === "failed" ? r.job.error_message : null, staff: false }
            : null,
      };
    });
    const counts = Object.fromEntries(STATES.map((s) => [s, all.filter((c) => c.state === s).length])) as Record<State, number>;
    const text = q.q.toLowerCase().replace(/^@/, "");
    const filtered = all
      .filter((c) => (q.state ? c.state === q.state : true) && (q.inSearch ? c.inSearch === (q.inSearch === "yes") : true) && (!text || c.name.toLowerCase().includes(text) || c.handle.toLowerCase().includes(text)))
      // Creators customers can find come first (owner, 7 Dec), then the chosen order.
      .sort((a, b) => Number(b.inSearch) - Number(a.inSearch) || (q.sort === "subscribers" ? (b.subscribers ?? -1) - (a.subscribers ?? -1) : q.sort === "recent" ? (b.lastReadAt ?? "").localeCompare(a.lastReadAt ?? "") : b.day - a.day));
    const today = new Date(new Date().toISOString().slice(0, 10)).getTime();
    const readToday = all.filter((c) => c.lastReadAt && new Date(c.lastReadAt).getTime() >= today);
    const [units] = await o.db.withSystem((tx) => tx.execute<{ n: string | null }>(sql`select sum(units) n from platform.provider_calls where provider = 'youtube' and created_at >= date_trunc('day', now())`));
    return sendOk(reply, youtubeChannelsSchema, {
      channels: filtered.slice(q.offset, q.offset + 50),
      total: filtered.length,
      counts,
      refreshedToday: {
        customers: readToday.filter((c) => c.lastRefresh && c.lastRefresh.account).length,
        automatic: readToday.filter((c) => c.lastRefresh && !c.lastRefresh.account && !c.lastRefresh.staff).length,
        staff: readToday.filter((c) => c.lastRefresh?.staff).length,
      },
      canRefresh: !!o.refresher,
      quotaUnitsToday: Number(units?.n ?? 0),
    });
  });

  app.get("/admin/v1/youtube/channels/:id/history", { preHandler: o.r("ops.youtube.read") }, async (req, reply) => {
    const { id } = parseInput(z.object({ id: z.uuid() }), req.params);
    const out = await o.db.withSystem(async (tx) => {
      const [jr] = await tx.execute<{ v: { at: string; status: string; error_message: string | null; account: string | null; email: string | null; credits: number | null }[] }>(sql`select platform.staff_youtube_refreshes(${id}) v`);
      const jobs = jr?.v ?? [];
      const life = await tx.execute<{ at: string; to_state: string; reason: string | null; source: string }>(sql`
        select e.created_at at, e.to_state, e.reason, e.source from gcp.creator_lifecycle_events e
        join gcp.creator_profiles p on p.id = e.profile_id where e.creator_id = ${id} and p.platform = 'youtube' order by e.created_at desc limit 50`);
      return [
        ...jobs.map((j) => ({ at: new Date(j.at).toISOString(), kind: "refresh" as const, status: j.status, by: j.email ?? "Customer", account: j.account, reason: j.status === "failed" ? j.error_message : null, credits: j.credits === null ? null : Number(j.credits) })),
        ...life.map((e) => ({ at: new Date(e.at).toISOString(), kind: "lifecycle" as const, status: e.to_state, by: e.source === "refresh_job" ? "Refresh" : e.source === "enrichment" ? "Read" : e.source, account: null, reason: e.reason, credits: null })),
        ...((await staffRefreshes(o.db, id)).get(id) ?? []).map((s) => ({ at: s.at, kind: "staff_refresh" as const, status: s.ok ? "completed" : "failed", by: s.by, account: null, reason: s.reason, credits: null })),
      ].sort((a, b) => b.at.localeCompare(a.at));
    });
    return sendOk(reply, youtubeHistorySchema, { events: out });
  });

  // Staff "Refresh now" (owner, 6 Dec): reads the channel again through the YouTube Data API only (never Apify), resets
  // its 30-day clock on success, reindexes it and is audited. Capped per staff member per day.
  app.post("/admin/v1/youtube/channels/:id/refresh", { preHandler: o.r("ops.youtube.refresh") }, async (req, reply) => {
    const { id } = parseInput(z.object({ id: z.uuid() }), req.params);
    const staff = o.staffOf(req);
    if (!o.refresher) throw new AppError("PROVIDER_UNAVAILABLE", "YouTube refreshes are switched off on this server (YOUTUBE_API_CALLS and a key are needed).");
    const [profile] = await o.db.withSystem((tx) => tx.execute<{ canonical_url: string; handle: string }>(sql`
      select p.canonical_url, p.handle from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id
      where p.creator_id = ${id} and p.platform = 'youtube' and c.status = 'active' limit 1`));
    if (!profile) throw new AppError("NOT_FOUND", "This YouTube channel is not in the catalogue");
    const refresher = o.refresher;
    // One staff member's refreshes run one at a time (a per-staff transaction lock held over the count, the YouTube call
    // and the audit row), so parallel requests cannot all pass the daily cap before any is recorded.
    const { ok, reason } = await o.db.withSystem(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`youtube-staff-refresh:${staff.staffId}`}))`);
      const [used] = await tx.execute<{ n: number }>(sql`
        select count(*)::int n from staff.audit_log where staff_id = ${staff.staffId} and action = 'youtube.channel.refreshed' and created_at >= date_trunc('day', now())`);
      if ((used?.n ?? 0) >= STAFF_REFRESH_DAILY_LIMIT) throw new AppError("RATE_LIMITED", `You have refreshed ${STAFF_REFRESH_DAILY_LIMIT} channels today, the daily limit. The automatic refresh still runs.`);
      const refresh = await refresher();
      let done = false;
      let why: string | null = null;
      try {
        const out = await refresh({ platform: "youtube", handle: profile.handle.replace(/^@/, ""), canonicalUrl: profile.canonical_url });
        done = out.kind === "saved" || out.kind === "reused";
        if (!done) why = "YouTube did not return this channel (it may be private, renamed or deleted).";
      } catch (err) {
        // Fixed wording only: a provider error can carry the request URL (and its API key), never stored or shown.
        why = err instanceof Error && /quota/i.test(err.message) ? "YouTube quota used up for today" : "YouTube could not be reached. Try again later.";
      }
      await recordStaffAudit(tx, { staffId: staff.staffId, action: "youtube.channel.refreshed", targetType: "creator", targetId: id, metadata: { ok: done, reason: why }, ip: req.ip ?? null, requestId: req.id });
      return { ok: done, reason: why };
    });
    if (ok && o.reindex) await o.reindex([id]);
    return sendOk(reply, z.object({ refreshed: z.boolean(), reason: z.string().nullable() }), { refreshed: ok, reason });
  });
}
