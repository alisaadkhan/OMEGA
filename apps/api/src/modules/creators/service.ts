import { creatorTopics, displayNiches } from "./topics";
import {
  searchFiltersSchema,
  searchFiltersShape,
  type CreatorProfile,
  type InterpretResponse,
  type LookupResponse,
  type RevealResponse,
  type SavedSearch,
  type SearchFilters,
  type SearchRequest,
  type SearchResponse,
  type EligibilityCoverage,
} from "@mushin/contracts";
import { accountOpenAction, approachAction } from "@mushin/contracts";
import { AppError, decryptSecret, type Logger, type TenantContext } from "@mushin/core";
import { and, eq, sql } from "drizzle-orm";
import { contactReveals, writeOutbox, type Db, type TenantTx } from "@mushin/db";
import type { Llm, SearchHit, SearchIndex } from "@mushin/integrations";
import type { CatalogSearch } from "./postgres-search";
import type { BillingService } from "../billing/index";
import { interpretOutputSchema, interpretSystemPrompt } from "./prompts";
import * as repo from "./repository";
import { cleanInterpretation, contactAvailability, fenced, freshnessOf, isContactable, isMinorProtected, maskBioContacts, meiliFilter, normalizeProfileUrl, refreshActionFor, sourceHash } from "./rules";
import { explainInterpretation } from "./understood";
import { combineFollowUp, type Previous } from "./follow-up";
import { toCards } from "./ranking";
import { suppressedUrls } from "./suppressions";
import { contactRoutes, hasCollabRoute } from "./contact-routes";
import { bioLinksFrom } from "@mushin/contracts";
import { locationOutcome, performanceAssessment } from "./profile-states";
import { assertCanPayCatalogSearch, chargeCatalogSearch, drawSearchPrice } from "./search-charge";
import { decodeCursor, encodeCursor } from "./cursor";
import { understandQuery } from "./understand";
import { understandQueryV2 } from "./understand-v2";
import { relevancePlan } from "./relevance";
import { matchReasons } from "./match-reasons";
import { countryLocked, creatorEligibility, ELIGIBILITY_VERSION, type EligibilityProfile } from "./eligibility";
import { DEFAULT_SOURCE_POLICY, restrictsDerived, type SourcePolicy } from "./source-policy";

export type CreatorsDeps = {
  /** Only tests that cover the old paid reveal set this; customers no longer get contact details (owner, 6 Dec). */
  contactReveal?: boolean;
  db: Db;
  index: SearchIndex;
  nativeSearch?: CatalogSearch;
  /** With Meilisearch as the backend: the always-maintained PostgreSQL projection answers while Meilisearch is unavailable. */
  fallbackSearch?: CatalogSearch;
  llm: Llm;
  billing: Pick<BillingService, "engine" | "getAccess" | "actionCost">;
  encryptionKey: Buffer;
  logger: Logger;
  now?: () => Date;
  /** Source-specific metric rules (DATA-004); defaults to the restrictive policy. */
  sourcePolicy?: SourcePolicy;
  /** Query understanding and terminology version (owner decision 2026-10-20): v1 (frozen, default) or v2. */
  searchProfile?: "v1" | "v2";
  /** Whether the worker that writes AI summaries runs; without it a profile says "unavailable" instead of "generating" forever. */
  workerAvailable?: () => Promise<boolean>;
};

const SETTINGS_TTL_MS = 60_000;
const MAX_SAVED_SEARCHES = 50;
const FILTER_ONLY_SORT = ["engagement_rate:desc", "authenticity_score:desc", "followers:desc"];

export function createCreatorsService(deps: CreatorsDeps) {
  const now = deps.now ?? (() => new Date());
  const policy = deps.sourcePolicy ?? DEFAULT_SOURCE_POLICY;
  const tenant = (ctx: TenantContext) => ({ userId: ctx.userId, workspaceId: ctx.workspaceId });
  let cached: { at: number; settings: repo.SearchSettings; niches: string[]; revealCost: number; refreshCost: Record<"refresh_data" | "refresh_tiktok", number>; openCost: Record<ReturnType<typeof accountOpenAction>, number>; approachCost: Record<ReturnType<typeof approachAction>, number> } | null = null;

  /** Search settings, the niche list and the reveal and refresh prices change rarely; reading them once a minute keeps search to one database query. */
  async function config(ctx: TenantContext) {
    if (cached && Date.now() - cached.at < SETTINGS_TTL_MS) return cached;
    const loaded = await deps.db.withTenant(tenant(ctx), async (tx) => ({ settings: await repo.getSearchSettings(tx), niches: await repo.activeNiches(tx) }));
    cached = {
      at: Date.now(),
      ...loaded,
      revealCost: await deps.billing.actionCost(ctx, "reveal_contact"),
      refreshCost: {
        refresh_data: await deps.billing.actionCost(ctx, "refresh_data"),
        refresh_tiktok: await deps.billing.actionCost(ctx, "refresh_tiktok"),
      },
      openCost: {
        open_account_small: await deps.billing.actionCost(ctx, "open_account_small"),
        open_account_medium: await deps.billing.actionCost(ctx, "open_account_medium"),
        open_account_large: await deps.billing.actionCost(ctx, "open_account_large"),
      },
      approachCost: {
        approach_small: await deps.billing.actionCost(ctx, "approach_small"),
        approach_medium: await deps.billing.actionCost(ctx, "approach_medium"),
        approach_large: await deps.billing.actionCost(ctx, "approach_large"),
        approach_xlarge: await deps.billing.actionCost(ctx, "approach_xlarge"),
      },
    };
    return cached;
  }

  /**
   * Meilisearch first when it is the backend; only its unavailability (not a bad request) falls back to PostgreSQL.
   * `needsPostgres`: the request uses a filter Meilisearch documents cannot answer (the price range: the rate lives on
   * gcp.creators, not in the document), so it goes to the PostgreSQL projection instead of ignoring the filter and
   * showing creators outside the range (FUNC-001, 25 Dec).
   */
  async function fromIndex(
    meili: () => Promise<{ hits: SearchHit[]; total: number }>,
    native: (s: CatalogSearch) => Promise<{ hits: SearchHit[]; total: number }>,
    o: { needsPostgres?: boolean } = {},
  ): Promise<{ hits: SearchHit[]; total: number; backend: "postgres" | "meilisearch" }> {
    if (deps.nativeSearch) return { ...(await native(deps.nativeSearch)), backend: "postgres" };
    if (o.needsPostgres) {
      if (!deps.fallbackSearch) throw new AppError("PROVIDER_UNAVAILABLE", "The price or claimed filter is not available right now. Remove it or try again later.");
      return { ...(await native(deps.fallbackSearch)), backend: "postgres" };
    }
    try {
      return { ...(await meili()), backend: "meilisearch" };
    } catch (err) {
      if (!deps.fallbackSearch || !(err instanceof AppError && err.code === "PROVIDER_UNAVAILABLE")) throw err;
      deps.logger.warn({ err }, "Meilisearch unavailable: catalog search answered from the PostgreSQL projection");
      return { ...(await native(deps.fallbackSearch)), backend: "postgres" };
    }
  }

  /**
   * Usage events (0065). Recorded after the answer is built and never allowed to fail it: an event that cannot be written
   * is logged and dropped. No query text and nothing about the viewer is exposed to staff.
   */
  async function recordSearch(
    ctx: TenantContext,
    e: { backend: "postgres" | "meilisearch"; results: number; complete: boolean; charged: boolean; hasText: boolean; filterCount: number; filters: SearchFilters },
  ) {
    // What was searched for, for the staff Stats page (owner, 25 Nov: most searched niche, platform and follower tier;
    // 0106). Never the search text: only the chosen filters; null means "any".
    const f = e.filters;
    const niches = f.niches.length > 0 ? f.niches : null;
    try {
      await deps.db.withTenant(tenant(ctx), (tx) =>
        tx.execute(sql`insert into wp.search_events (workspace_id, user_id, backend, results, complete, charged, has_text, filter_count, niches, platform, min_followers, max_followers)
          values (${ctx.workspaceId}, ${ctx.userId}, ${e.backend}, ${e.results}, ${e.complete}, ${e.charged}, ${e.hasText}, ${e.filterCount},
            ${niches === null ? null : sql`array[${sql.join(niches.map((n) => sql`${n}`), sql`, `)}]::text[]`}, ${f.platform ?? null}, ${f.followersMin ?? null}, ${f.followersMax ?? null})`),
      );
    } catch (err) {
      deps.logger.warn({ err }, "search event not recorded");
    }
  }
  /** One view per person and creator per 30 minutes (repeated opens and reloads count once). */
  async function recordView(ctx: TenantContext, creatorId: string, platform: string) {
    try {
      await deps.db.withTenant(tenant(ctx), (tx) =>
        tx.execute(sql`insert into wp.creator_profile_views (workspace_id, user_id, creator_id, platform)
          select ${ctx.workspaceId}, ${ctx.userId}, ${creatorId}, ${platform}
          where not exists (select 1 from wp.creator_profile_views v where v.user_id = ${ctx.userId} and v.creator_id = ${creatorId} and v.viewed_at > now() - interval '30 minutes')`),
      );
    } catch (err) {
      deps.logger.warn({ err }, "profile view not recorded");
    }
  }

  // ── search (Brain-1, spec §4) ──────────────────────────────────────────────
  async function search(ctx: TenantContext, req: SearchRequest): Promise<SearchResponse> {
    if (req.filters.audienceCountry) throw new AppError("PROVIDER_UNAVAILABLE", "Audience-country filtering is unavailable until a verified audience analytics source is connected.");
    const t = now();
    const { settings } = await config(ctx);
    // What the text asks for: topic words to match, role words for ranking, and clearly stated platform, follower or
    // engagement ranges as filters (explicit filters win). Billing and cursors stay bound to the request as sent.
    const v2 = deps.searchProfile === "v2" ? understandQueryV2(req.text) : null;
    const read = v2 ? { text: v2.text, optional: v2.boost, filters: v2.filters } : understandQuery(req.text);
    // A lone letter or short word the reader drops as filler ("a", "i", "the") is still what the user typed: search it
    // as the start of a name rather than showing everyone (owner, 22 Nov). A stated platform or range keeps its meaning.
    const raw = req.text.trim();
    const typedOnly = !read.text && raw.length > 0 && raw.length <= 3 && /^[\p{L}\p{N}]+$/u.test(raw) && Object.values(read.filters).every((v) => v === undefined);
    const understood = typedOnly ? { ...read, text: raw.toLowerCase() } : read;
    const merged = {
      ...req.filters,
      platform: req.filters.platform ?? understood.filters.platform,
      followersMin: req.filters.followersMin ?? understood.filters.followersMin,
      followersMax: req.filters.followersMax ?? understood.filters.followersMax,
      engagementMin: req.filters.engagementMin ?? understood.filters.engagementMin,
      // Owner, 1 Dec: customers only see creators they can email (an address not shown to be invalid). Always on.
      hasEmail: true,
    };
    const parsed = searchFiltersSchema.safeParse(merged);
    if (!parsed.success) throw new AppError("VALIDATION_FAILED", "The search asks for an impossible range (the minimum is above the maximum). Adjust it and search again.", { reason: "conflicting_range" });
    const q = { ...req, text: understood.text, filters: parsed.data };
    // What the text is about, read from the user's own topic words for both profiles (v2 rewrites "pubg" to "gaming").
    const relevance = relevancePlan(v2 ? understandQuery(req.text).text : understood.text);
    // A search the workspace cannot pay for is refused before it runs, whatever it would find (no zero-credit oracle).
    // One price per search, drawn once (owner, 7 Dec: random in the range), so the check and the charge agree.
    const amount = await drawSearchPrice(deps.db, ctx, req.confirmedCost);
    await assertCanPayCatalogSearch({ db: deps.db, billing: deps.billing, now }, ctx, req, amount);
    // Without text, Meilisearch returns matches in storage order; sorting by the fit score's strongest signals keeps the
    // capped candidate pool on the best creators when more match than it holds (SRS REQ-02.03).
    const { hits, total: indexTotal, backend } = await fromIndex(
      () =>
        deps.index.search({
          text: q.text,
          filter: meiliFilter(q.filters, t, settings.fresh.agingDays, q.text),
          limit: settings.candidatePool,
          ...(q.text ? {} : { sort: FILTER_ONLY_SORT }),
        }),
      (s) => s.search({ text: q.text, boost: understood.optional, filters: q.filters, freshCurrentDays: settings.fresh.agingDays, now: t, limit: settings.candidatePool, relevance, ...(v2?.groups.length ? { plan: v2.groups } : {}) }, tenant(ctx)),
      { needsPostgres: q.filters.rateMinPkr !== undefined || q.filters.rateMaxPkr !== undefined || q.filters.claimedOnly === true },
    );
    const scores = new Map(hits.map((h) => [h.id, h.rankingScore]));

    const rows = await deps.db.withTenant(tenant(ctx), (tx) => repo.cardRows(tx, hits.map((h) => h.id), true, ctx.workspaceId));
    // Only creators with a usable email reach this point (hasEmail above; owner, 1 Dec, now that live holds contacts).
    const cards = toCards(rows, q, settings, t, scores, policy, { byRelevance: relevance !== null, emailFirst: true, customerSearchEligible: true });
    const start = decodeCursor(req, req.cursor, settings.pageSize);
    // Paid only once the search has answered with at least one eligible creator (owner decision 2026-10-28: a search
    // that finds none costs nothing); refused (no results returned) when the price or balance does not allow it.
    const charge = cards.length === 0 ? { charged: false, creditsCharged: 0 } : await chargeCatalogSearch({ db: deps.db, billing: deps.billing, now }, ctx, req, amount);
    // Why each creator on this page matched (CAT-005), from the text the projection indexed; ordering is unchanged.
    const page = cards.slice(start, start + settings.pageSize);
    const fields = q.text ? new Map((await deps.db.withTenant(tenant(ctx), (tx) => repo.matchFieldRows(tx, page.map((c) => c.id)))).map((f) => [f.id, f])) : new Map();
    // Claimed badge (Stage 2): which creators on this page verified their profile in the creator portal.
    const claimed = page.length ? new Set((await deps.db.withTenant(tenant(ctx), (tx) => tx.execute<{ id: string }>(sql`select id from creator.claimed_creator_ids(${`{${page.map((c) => c.id).join(",")}}`}::uuid[]) id`))).map((r) => r.id)) : new Set<string>();
    // Rating badge (0165): brands' revealed reviews from completed MUSHIN deals (both sides reviewed or the window passed).
    const ratings = page.length ? new Map((await deps.db.withSystem((tx) => tx.execute<{ id: string; n: number; avg: string }>(sql`
      select o.creator_id id, count(*)::int n, round(avg(r.rating), 1)::text avg from escrow.order_reviews r join escrow.orders o on o.id = r.order_id
      where o.creator_id = any(${`{${page.map((c) => c.id).join(",")}}`}::uuid[]) and r.reviewer_role = 'brand' and r.status <> 'hidden'
        and (r.revealed_at is not null or r.reveal_at <= now() or exists (select 1 from escrow.order_reviews x where x.order_id = r.order_id and x.reviewer_role = 'creator'))
      group by 1`))).map((r) => [r.id, { average: Number(r.avg), count: r.n }])) : new Map<string, { average: number; count: number }>();
    // Owner, 6 Dec: customers see no profile or bio links, so none are read.
    const results = page.map((c) => {
      const f = fields.get(c.id);
      return { ...c, claimed: claimed.has(c.id), dealRating: ratings.get(c.id) ?? { average: null, count: 0 }, bioLinks: [], matchedOn: f ? matchReasons(q.text, f) : [] };
    });
    // A new search is its first page; paging, sorting and repeats are the same search.
    if (!req.cursor) {
      const filterCount = Object.values(parsed.data).filter((v) => v !== undefined && v !== null && v !== false && !(Array.isArray(v) && v.length === 0)).length;
      await recordSearch(ctx, { backend, results: cards.length, complete: hits.length < settings.candidatePool, charged: charge.charged, hasText: q.text.trim().length > 0, filterCount, filters: q.filters });
    }
    return {
      ...charge,
      understood: { text: understood.text, filters: Object.fromEntries(Object.entries(understood.filters).filter(([k, v]) => v !== undefined && req.filters[k as keyof typeof req.filters] === undefined)) },
      results,
      nextCursor: start + settings.pageSize < cards.length ? encodeCursor(req, start + settings.pageSize) : null,
      prevCursor: start > 0 ? encodeCursor(req, Math.max(0, start - settings.pageSize)) : null,
      // A full pool means more creators matched than were scored; the index's estimate is then the better total.
      total: hits.length >= settings.candidatePool ? Math.max(cards.length, indexTotal) : cards.length,
      page: Math.floor(start / settings.pageSize) + 1,
      pageSize: settings.pageSize,
      fewResults: cards.length < settings.fewResults,
      complete: hits.length < settings.candidatePool,
      platformCounts: {
        instagram: cards.filter((c) => c.platform === "instagram").length,
        tiktok: cards.filter((c) => c.platform === "tiktok").length,
        youtube: cards.filter((c) => c.platform === "youtube").length,
        facebook: cards.filter((c) => c.platform === "facebook").length,
      },
    };
  }

  async function interpret(ctx: TenantContext, text: string, previous?: Previous): Promise<InterpretResponse> {
    const { niches } = await config(ctx);
    const { value } = await deps.llm.complete({
      feature: "search_interpret",
      system: interpretSystemPrompt(niches),
      input: fenced("query", text),
      schema: interpretOutputSchema,
      timeoutMs: 8_000,
      ctx: { workspaceId: ctx.workspaceId, requestId: ctx.requestId },
    });
    const cleaned = cleanInterpretation(value, niches);
    const reading = { ...cleaned, understood: explainInterpretation(text, cleaned), followUp: null };
    if (!previous) return reading;
    const combined = combineFollowUp({ text: previous.text, filters: searchFiltersShape.parse(previous.filters) }, reading, text);
    return { ...reading, chips: combined.chips, understood: { ...reading.understood, basis: combined.basis }, followUp: combined.followUp };
  }

  /** Omnibar (SRS §3.1): a profile URL is matched exactly; anything else searches names and handles. */
  async function lookup(ctx: TenantContext, q: string): Promise<LookupResponse> {
    const url = normalizeProfileUrl(q);
    let ids: string[];
    let locked = false;
    if (url) {
      const id = await deps.db.withTenant(tenant(ctx), (tx) => repo.findIdByCanonicalUrl(tx, url.canonicalUrl));
      // A link to a creator locked by the catalogue rules (elig-2) reveals nothing unless this workspace already holds it.
      const visible = id ? await deps.db.withTenant(tenant(ctx), async (tx) => { const e = (await repo.eligibilityOf(tx, [id], now())).get(id); return (e !== undefined && !countryLocked(e)) || (await repo.workspaceHasCreator(tx, id)); }) : false;
      locked = id !== null && !visible;
      ids = id && visible ? [id] : [];
    } else {
      ids = (await fromIndex(
        () => deps.index.search({ text: q, filter: meiliFilter(searchFiltersShape.parse({}), now(), 0), limit: 8 }),
        (s) => s.search({ text: q, filters: searchFiltersShape.parse({}), freshCurrentDays: 0, now: now(), limit: 8 }, tenant(ctx)),
      )).hits.map((h) => h.id);
    }
    const order = new Map(ids.map((id, i) => [id, i]));
    const rows = await deps.db.withTenant(tenant(ctx), (tx) => repo.cardRows(tx, ids, true));
    const { refreshCost } = await config(ctx);
    const suppressed = url && ids.length === 0 ? await deps.db.withTenant(tenant(ctx), (tx) => suppressedUrls(tx, [url.canonicalUrl])) : new Set<string>();
    // A profile link MUSHIN does not have yet can be added (a hidden creator's link matched an id, so it is not addable).
    const addable =
      url && ids.length === 0 && !locked && !suppressed.has(url.canonicalUrl)
        ? {
            platform: url.platform,
            handle: (url.canonicalUrl.split("/").pop() ?? "").replace(/^@/, ""),
            url: url.canonicalUrl,
            cost: refreshCost[refreshActionFor(url.platform)],
          }
        : null;
    return {
      matches: rows
        .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
        .map((r) => ({ id: r.id, displayName: r.displayName, handle: r.primaryHandle, platform: r.primaryPlatform, avatarUrl: r.avatarUrl })),
      addable,
    };
  }

  // ── saved searches (REQ-02.04) ────────────────────────────────────────────
  function toSaved(r: repo.SavedSearchRow): SavedSearch {
    const filters = searchFiltersShape.safeParse(r.filters);
    return {
      id: r.id,
      name: r.name,
      queryText: r.queryText,
      filters: filters.success ? filters.data : searchFiltersShape.parse({}),
      createdAt: r.createdAt.toISOString(),
    };
  }

  async function listSaved(ctx: TenantContext): Promise<{ searches: SavedSearch[] }> {
    const rows = await deps.db.withTenant(tenant(ctx), (tx) => repo.listSavedSearches(tx, ctx.workspaceId));
    return { searches: rows.map(toSaved) };
  }

  async function createSaved(ctx: TenantContext, body: { name: string; queryText: string; filters: SearchFilters }): Promise<SavedSearch> {
    return deps.db.withTenant(tenant(ctx), async (tx) => {
      if ((await repo.countSavedSearches(tx, ctx.workspaceId)) >= MAX_SAVED_SEARCHES) {
        throw new AppError("CONFLICT", `You can keep up to ${MAX_SAVED_SEARCHES} saved searches. Delete one first.`);
      }
      return toSaved(
        await repo.insertSavedSearch(tx, { workspaceId: ctx.workspaceId, name: body.name, queryText: body.queryText, filters: body.filters, createdBy: ctx.userId }),
      );
    });
  }

  async function deleteSaved(ctx: TenantContext, id: string): Promise<void> {
    const deleted = await deps.db.withTenant(tenant(ctx), (tx) => repo.deleteSavedSearch(tx, ctx.workspaceId, id));
    if (!deleted) throw new AppError("NOT_FOUND", "Saved search not found");
  }

  // ── profile (spec §5) ──────────────────────────────────────────────────────
  async function summaryState(tx: TenantTx, ctx: TenantContext, c: repo.CreatorRow, hash: string, workerUp: boolean): Promise<CreatorProfile["summary"]> {
    // A possible minor's data is never sent to the AI, and no earlier summary is shown (SRS §5.2, §5.5).
    if (isMinorProtected(c)) return { status: "unavailable", text: null, model: null, generatedAt: null };
    if (c.aiSummary !== null && c.aiSummarySourceHash === hash) {
      return { status: "ready", text: c.aiSummary, model: c.aiSummaryModel, generatedAt: c.aiSummaryAt?.toISOString() ?? null };
    }
    // Nothing would write it: say so (the previous text, if any, is still shown) and request it on a later view.
    if (!workerUp) return { status: "unavailable", text: c.aiSummary, model: c.aiSummaryModel, generatedAt: c.aiSummaryAt?.toISOString() ?? null };
    const requested = await repo.requestSummary(tx, c.id, hash);
    if (requested) {
      await writeOutbox(tx, {
        eventType: "creator.summary_requested",
        aggregateType: "creator",
        aggregateId: c.id,
        workspaceId: null,
        payload: { creatorId: c.id, sourceHash: hash },
        requestId: ctx.requestId,
      });
    }
    const failedLast = !requested && c.aiSummaryFailedAt !== null && (c.aiSummaryAt === null || c.aiSummaryFailedAt > c.aiSummaryAt);
    // While a new version is written, the previous text (if any) is still shown.
    return { status: failedLast ? "unavailable" : "generating", text: c.aiSummary, model: c.aiSummaryModel, generatedAt: c.aiSummaryAt?.toISOString() ?? null };
  }

  async function profile(ctx: TenantContext, id: string): Promise<CreatorProfile> {
    const t = now();
    const { settings, revealCost, refreshCost, openCost, approachCost } = await config(ctx);
    const workerUp = deps.workerAvailable ? await deps.workerAvailable() : true;
    const shown = await deps.db.withTenant(tenant(ctx), async (tx) => {
      const c = await repo.getCreator(tx, id);
      if (!c || c.status === "erased" || c.status === "removal_requested") throw new AppError("NOT_FOUND", "Creator not found");
      const profiles = await repo.getProfiles(tx, id);
      // Locked by the Pakistan-only rule (elig-2: no profile of the creator is Pakistani): only a workspace that already
      // holds the creator may open it; an id from anywhere else gets the same answer as an unknown id. Other exclusions
      // (follower count, possible minor) keep their existing behaviour: the profile opens, labelled or protected.
      if (countryLocked(profileEligibilityView(c, profiles, t)) && !(await repo.workspaceHasCreator(tx, id))) throw new AppError("NOT_FOUND", "Creator not found");
      const snap = await repo.latestSnapshot(tx, id);
      const contacts = await repo.contactSummaries(tx, id);
      // Quotes come from the creator's own posts and bio: withheld under minor protection, like links.
      const attributeEvidence = isMinorProtected(c) ? [] : await repo.attributeEvidence(tx, id);
      const primary = profiles.find((p) => p.platform === c.primaryPlatform) ?? profiles[0];
      // Owner, 6 Dec: customers never see a creator's email, phone or profile links; they reach the creator through
      // Approach. With the old paid reveal switched off (the default), every contact-bearing field below stays empty.
      const legacy = deps.contactReveal === true;
      // Owner, 6 Dec: the creator's other accounts open side by side for a price by size; until one is opened, its numbers
      // are not part of this answer (only the main platform's are).
      // A reading that failed counts as not opened (audit 7 Dec: it used to show "Reading…" for ever); opening it again retries.
      const opens = await tx.execute<{ platform: string; target_creator_id: string | null; job_id: string | null }>(sql`
        select o.platform, o.target_creator_id, o.job_id from wp.account_opens o left join wp.discovery_jobs j on j.id = o.job_id
        where o.workspace_id = ${ctx.workspaceId} and o.creator_id = ${id} and not (o.target_creator_id is null and j.status = 'failed')`);
      const linkRows = isMinorProtected(c) ? [] : await tx.execute<{ platform: string }>(sql`
        select distinct platform from gcp.creator_links where creator_id = ${id} and platform in ('instagram', 'tiktok', 'youtube')`);
      const sizePrice = openCost[accountOpenAction(Math.max(0, ...profiles.map((x) => x.followers ?? 0)))];
      const openedSet = new Map(opens.map((o) => [o.platform, o]));
      const otherPlatforms = [...new Set([...profiles.map((x) => x.platform), ...linkRows.map((r) => r.platform)])].filter((pl) => pl !== c.primaryPlatform) as ("instagram" | "tiktok" | "youtube")[];
      const otherAccounts = otherPlatforms.map((pl) => {
        const o = openedSet.get(pl);
        const read = profiles.some((x) => x.platform === pl);
        return { platform: pl, status: o ? (o.target_creator_id || read ? ("opened" as const) : ("reading" as const)) : read ? ("ready" as const) : ("not_read" as const), price: sizePrice, creatorId: o?.target_creator_id ?? (read && o ? id : null) };
      });
      const shownProfiles = profiles.filter((x) => x.platform === c.primaryPlatform || (openedSet.has(x.platform) && !openedSet.get(x.platform)?.job_id));
      const links = legacy && !isMinorProtected(c) ? await repo.linkedAccounts(tx, id) : [];
      const revealed = legacy ? await repo.hasReveal(tx, ctx.workspaceId, id) : false;
      const values = new Map<string, string>();
      if (revealed) for (const v of await repo.revealedContacts(tx, id)) values.set(v.id, decryptSecret(v.value_encrypted, deps.encryptionKey));
      const summary = await summaryState(tx, ctx, c, sourceHash(repo.buildSummarySource(c, profiles, snap)), workerUp);
      const evidence = snap?.evidenceBreakdown ?? [];
      const iso = (d: Date | null) => d?.toISOString() ?? null;
      const [rate] = await tx.execute<{ pkr: number | null }>(sql`select rate_per_video_pkr pkr from gcp.creators where id = ${id}`);
      const publishedRates = await tx.execute<{ id: string; service: string; amount: number; amount_label: string | null; currency: string; deliverables: string; terms: string; origin: "admin" | "creator" | "legacy"; updated_at: string }>(sql`
        select id, service, amount::float8 amount, amount_label, currency, deliverables, terms, origin, updated_at
        from platform.creator_rates where creator_id = ${id} and publication_status = 'published'
        order by service, amount, currency, updated_at desc`);
      return {
        ratePerVideoPkr: rate?.pkr ?? null,
        rates: publishedRates.map((r) => ({ id: r.id, service: r.service, amount: r.amount, amountLabel: r.amount_label, currency: r.currency,
          deliverables: r.deliverables, terms: r.terms, source: r.origin === "creator" ? "creator" as const : "catalogue" as const,
          updatedAt: new Date(r.updated_at).toISOString() })),
        id: c.id,
        displayName: c.displayName,
        handle: c.primaryHandle,
        platform: c.primaryPlatform,
        avatarUrl: c.avatarUrl,
        city: c.city,
        country: c.country,
        countrySource: c.countrySource,
        niches: c.niches,
        nicheLabels: displayNiches(c.niches, creatorTopics({ niches: c.niches, displayName: c.displayName, handle: c.primaryHandle, tags: c.tags, bios: profiles.map((x) => x.bio) })),
        nicheClassification: c.nicheStatus ? { main: c.nicheMain, status: c.nicheStatus, confidence: c.nicheConfidence, source: c.nicheSource, postsAssessed: c.nichePostsAssessed } : null,
        tags: c.tags,
        verified: c.verified,
        otherAccounts,
        profiles: shownProfiles.map((p) => ({
          platform: p.platform,
          handle: p.handle,
          url: legacy ? p.canonicalUrl : "",
          avatarUrl: p.avatarUrl ?? null,
          verified: p.verified ?? false,
          followers: p.followers,
          following: p.following,
          posts: p.posts,
          // Averages and rates are MUSHIN-derived; observed counts above stay visible.
          engagementRate: restrictsDerived(p.platform, policy) ? null : p.engagementRate,
          avgLikes: restrictsDerived(p.platform, policy) ? null : p.avgLikes,
          avgComments: restrictsDerived(p.platform, policy) ? null : p.avgComments,
          avgViews: restrictsDerived(p.platform, policy) ? null : p.avgViews,
          typicalViews: restrictsDerived(p.platform, policy) || p.medianViews === null ? null : Math.round(p.medianViews),
          engagementPerView: p.platform === "tiktok" ? (p.engagementPerView ?? null) : null,
          typicalViewsSample: restrictsDerived(p.platform, policy) ? null : p.performanceViewsSample,
          typicalViewsFormat: restrictsDerived(p.platform, policy) ? null : (p.performanceFormat as "reel" | "video" | null),
          engagementSample: restrictsDerived(p.platform, policy) ? null : p.performanceEngagementSample,
          metricsNote: restrictsDerived(p.platform, policy) ? ("policy_restricted" as const) : p.performanceAt === null && p.engagementRate === null ? ("not_collected" as const) : p.medianViews === null && p.engagementRate === null ? ("insufficient_posts" as const) : null,
          postsPerWeek: restrictsDerived(p.platform, policy) || p.platform === "youtube" ? null : p.postsPerWeek,
          lastPostAt: p.lastPostAt ? p.lastPostAt.toISOString() : null,
          location: locationOutcome(p.countryStatus, p.bio, p.pakistaniDiaspora),
          ...(({ badge, signals }) => ({ performanceBadge: badge, qualitySignals: signals }))(performanceAssessment(p, { restricted: restrictsDerived(p.platform, policy), now: t })),
          // Emails and phone numbers in the bio stay hidden until this workspace reveals the contacts.
          bio: revealed ? p.bio : maskBioContacts(p.bio),
          freshness: {
            followers: freshnessOf(p.followersUpdatedAt, t, settings.fresh),
            engagement: freshnessOf(p.engagementUpdatedAt, t, settings.fresh),
            audience: freshnessOf(p.audienceUpdatedAt, t, settings.fresh),
          },
          updatedAt: { followers: iso(p.followersUpdatedAt), engagement: iso(p.engagementUpdatedAt), audience: iso(p.audienceUpdatedAt) },
        })),
        summary,
        // Never a score without the evidence behind it (SRS REQ-01.02, §5.5).
        authenticity: restrictsDerived(c.primaryPlatform, policy)
          ? { status: "restricted" as const, reason: "youtube_api_policy" as const }
          : snap && snap.authenticityScore !== null && evidence.length > 0
            ? { status: "assessed" as const, score: snap.authenticityScore, fakeFollowerPct: c.fakeFollowerPct, evidence, assessedAt: snap.createdAt.toISOString() }
            : c.assessmentStatus === "pending"
              ? { status: "pending" as const }
              : c.assessmentStatus === "insufficient_data"
                ? { status: "insufficient_data" as const }
                : { status: "not_assessed" as const },
        contacts: legacy
          ? contacts.map((k) => ({
              id: k.id, kind: k.kind, masked: k.masked, trust: k.trust, value: values.get(k.id) ?? null, source: k.source,
              firstSeenAt: k.firstSeenAt.toISOString(), lastSeenAt: k.lastSeenAt.toISOString(), status: k.status, checkedAt: iso(k.checkedAt), checkDetail: k.checkDetail,
            }))
          : [],
        // A "DM for collab" line counts only where routes are shown at all (never for a possible minor).
        contactAvailability: contactAvailability(contacts, { collabRoute: !isMinorProtected(c) && hasCollabRoute(profiles.map((x) => maskBioContacts(x.bio ?? ""))) }),
        eligibility: profileEligibilityView(c, profiles, t),
        revealed,
        // The Approach price for this creator's size (owner, 9 Dec); the old paid reveal keeps its own price.
        revealCost: legacy ? revealCost : approachCost[approachAction(Math.max(0, ...profiles.map((x) => x.followers ?? 0)))],
        refreshCost: refreshCost[refreshActionFor(c.primaryPlatform)],
        refreshCosts: { instagram: refreshCost.refresh_data, tiktok: refreshCost.refresh_tiktok, youtube: refreshCost.refresh_data },
        // Links can lead to a possible minor as directly as a contact can (SRS §5.5).
        // A WhatsApp link carries the phone number: listed only once the workspace has revealed the contacts.
        // Owner, 6 Dec: customers see only Instagram, TikTok and YouTube accounts, never websites or other links.
        linkedAccounts: repo.withoutPhoneLinks(links, revealed).filter((l) => l.platform === "instagram" || l.platform === "tiktok" || l.platform === "youtube"),
        // Owner, 6 Dec: only Instagram, TikTok and YouTube accounts are ever shown to customers.
        bioLinks: legacy ? bioLinksFrom((await repo.bioLinkUrls(tx, [id], revealed ? new Set([id]) : new Set())).get(id) ?? []).filter((l) => l.kind === "instagram" || l.kind === "tiktok" || l.kind === "youtube") : [],
        // Minor protection hides routes like links; bios are the creator's own public text.
        contactRoutes: legacy && !isMinorProtected(c) ? contactRoutes({ bios: profiles.map((x) => maskBioContacts(x.bio ?? "")), links: repo.withoutPhoneLinks(links, revealed), contactKinds: contacts.map((k) => k.kind), ownHandles: profiles.map((x) => x.handle) }) : null,
        lastScrapedAt: iso(primary?.lastScrapedAt ?? null),
        minorProtected: isMinorProtected(c),
        // Something worth revealing: not only addresses shown not to work.
        hasContacts: isContactable(contactAvailability(contacts)),
        mergedInto: c.mergedIntoId,
        attributeEvidence: attributeEvidence.map((e) => ({ ...e, quote: revealed ? e.quote : maskBioContacts(e.quote), observedAt: e.observedAt.toISOString() })),
      };
    });
    await recordView(ctx, shown.id, shown.platform);
    return shown;
  }

  // ── contact reveal (spec D4) ──────────────────────────────────────────────
  async function reveal(ctx: TenantContext, id: string, confirmedCost: number): Promise<RevealResponse> {
    // Owner, 6 Dec: contact details are no longer sold or shown to customers; Approach reaches the creator instead.
    if (deps.contactReveal !== true) throw new AppError("FORBIDDEN", "MUSHIN no longer shows creators' contact details. Use Approach to write to the creator through MUSHIN.", { reason: "reveal_retired", creatorId: id, confirmedCost });
    return deps.db.withTenant(tenant(ctx), async (tx) => {
      const c = await repo.getCreator(tx, id);
      if (!c || c.status !== "active") throw new AppError("NOT_FOUND", "Creator not found");
      // A creator locked by the Pakistan-only rule answers like an unknown id here too, unless this workspace holds it (BUG-32).
      if (countryLocked(profileEligibilityView(c, await repo.getProfiles(tx, id), now())) && !(await repo.workspaceHasCreator(tx, id))) throw new AppError("NOT_FOUND", "Creator not found");
      if (isMinorProtected(c)) throw new AppError("FORBIDDEN", "Contact details of possible minors cannot be revealed.", { reason: "minor_protected" });
      if (!isContactable(contactAvailability(await repo.contactSummaries(tx, id)))) {
        throw new AppError("CONFLICT", "We have no contact details for this creator yet.", { reason: "no_contacts" });
      }
      // The reveal row comes first: a simultaneous duplicate waits on its key and then finds it, so only one request pays.
      let charged = false;
      if (await repo.insertReveal(tx, ctx.workspaceId, id, ctx.userId)) {
        const held = await deps.billing.engine.spendInstant(
          tx,
          ctx.workspaceId,
          { action: "reveal_contact", confirmedCost, refType: "creator", refId: id },
          { userId: ctx.userId, requestId: ctx.requestId },
        );
        await repo.setRevealReservation(tx, ctx.workspaceId, id, held.reservationId);
        charged = true;
      }
      const values = await repo.revealedContacts(tx, id);
      return { contacts: values.map((v) => ({ id: v.id, kind: v.kind, value: decryptSecret(v.value_encrypted, deps.encryptionKey), trust: v.trust })), charged };
    });
  }

  /**
   * Reassess one creator from what MUSHIN already stored (owner master directive 2026-11-03, Part 6): profile, location,
   * account type, metrics and niche are re-decided by the worker from the last provider answer. No niche is needed, no
   * credits are charged and no discovery run or provider fetch starts; search is re-projected when it finishes.
   */
  async function reassess(ctx: TenantContext, id: string): Promise<{ status: "queued" | "recent" }> {
    // Visibility is decided as the customer (row-level security), like opening the profile.
    await deps.db.withTenant(tenant(ctx), async (tx) => {
      const c = await repo.getCreator(tx, id);
      if (!c || c.status !== "active") throw new AppError("NOT_FOUND", "Creator not found");
      if (countryLocked(profileEligibilityView(c, await repo.getProfiles(tx, id), now())) && !(await repo.workspaceHasCreator(tx, id))) throw new AppError("NOT_FOUND", "Creator not found");
    });
    // The record is shared by every customer: one reassessment per creator per 24 hours, so nobody can keep re-rolling
    // its assessment (security review 2026-11-03). Serialised per creator so simultaneous requests queue only one.
    return deps.db.withSystem(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`reassess:${id}`}, 0))`);
      const [recent] = await tx.execute<{ n: number }>(sql`select count(*)::int n from platform.outbox where aggregate_id = ${id} and event_type = 'creator.assessment_requested' and created_at > now() - interval '24 hours'`);
      if ((recent?.n ?? 0) > 0) return { status: "recent" as const };
      await writeOutbox(tx, { eventType: "creator.assessment_requested", aggregateType: "creator", aggregateId: id, workspaceId: ctx.workspaceId, payload: { creatorId: id }, requestId: ctx.requestId });
      return { status: "queued" as const };
    });
  }

  /** SRS §6.3 "deletable per workspace": the workspace forgets contacts it revealed (no refund). */
  async function forgetReveal(ctx: TenantContext, creatorId: string): Promise<void> {
    if (ctx.role !== "owner" && ctx.role !== "admin") throw new AppError("FORBIDDEN", "Only the team owner or an admin can remove revealed contacts.");
    await deps.db.withTenant(tenant(ctx), (tx) => tx.delete(contactReveals).where(and(eq(contactReveals.workspaceId, ctx.workspaceId), eq(contactReveals.creatorId, creatorId))));
  }

  /** Staff coverage report (counts only) under the eligibility policy. */
  async function eligibilityCoverage(): Promise<EligibilityCoverage> {
    const t = now();
    return { policy: ELIGIBILITY_VERSION, at: t.toISOString(), ...(await deps.db.withSystem((tx) => repo.eligibilityCoverage(tx, t))) };
  }

  return { search, interpret, lookup, listSaved, createSaved, deleteSaved, profile, reveal, forgetReveal, reassess, eligibilityCoverage };
}

export type CreatorsService = ReturnType<typeof createCreatorsService>;

/** The profile view of eligibility (elig-1): the creator verdict and each profile's own (no counts beyond what the profile shows). */
function profileEligibilityView(
  c: { status: string; isMinor: boolean; minorOverrideByStaffId: string | null; organisation: boolean },
  profiles: { platform: "instagram" | "tiktok" | "youtube"; canonicalUrl: string; followers: number | null; followersUpdatedAt: Date | null; lastPostAt: Date | null; availability?: EligibilityProfile["availability"]; country?: string | null; countryStatus?: "pakistan" | "foreign" | "unknown" | "conflicting"; countryCheckedAt?: Date | null; pakistaniDiaspora?: boolean | null }[],
  now: Date,
) {
  const e = creatorEligibility(c, profiles.map((p) => ({ ...p, followers: p.platform === "youtube" && p.followers === 0 ? null : p.followers, country: { code: p.country ?? null, status: p.countryStatus ?? null, checkedAt: p.countryCheckedAt ?? null, diaspora: p.pakistaniDiaspora ?? null } })), now);
  return {
    eligible: e.eligible,
    version: e.version,
    reasons: e.reasons,
    qualifyingPlatforms: e.qualifyingPlatforms,
    flags: e.flags,
    profiles: e.profiles.map((p) => ({ platform: p.platform, qualifies: p.qualifies, reasons: p.reasons, flags: p.flags })),
  };
}
