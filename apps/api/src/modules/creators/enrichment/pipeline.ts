import { POST_NICHE_MIN_FOLLOWERS } from "./niche-evidence";
import { randomUUID } from "node:crypto";
import { contentPerformance } from "../eligibility-v3";
import { sha256Hex, type Logger } from "@mushin/core";
import type { DiscoveryJobStep } from "@mushin/contracts";
import type { Db, TenantTx } from "@mushin/db";
import { AVATAR_BUCKET, ProviderError, RAW_PAYLOAD_BUCKET, type Llm, type ObjectStorage, type ProfileScraper } from "@mushin/integrations";
import { activeNiches } from "../repository";
import type { CreatorPlatform } from "../rules";
import { assessCreator, type Assessment } from "./assessment";
import { fetchAvatar } from "./avatar";
import { extractContacts, extractLinks } from "./links";
import { minorByRules } from "./minors";
import * as repo from "./repository";
import { measureSignals, profileMetrics, type SignalReport } from "./signals";
import { standardize, type StandardProfile } from "./standardize";
import { deriveAttributes, withSemanticNiche } from "./attribute-evidence";
import { semanticNiche } from "./semantic-niche";
import { recordAvailability } from "../lifecycle";
import { suppressedUrls } from "../suppressions";
import { profileCountry } from "./country-evidence";

/**
 * YouTube location pre-screen (owner 2026-11-02): a channel whose declared country (snippet.country) is not Pakistan is
 * saved and flagged foreign by the country rule without an AI assessment. A channel that declares no country stays
 * unknown (never passed by default) and is assessed as usual, since its bio may still state Pakistan.
 */
export function youtubeDeclaredForeign(p: StandardProfile): boolean {
  return p.platform === "youtube" && p.country !== null && profileCountry({ bio: p.bio, platformCountry: p.country, confirmed: null }).status === "foreign";
}

/** YouTube API Services: non-authorised data may not be stored beyond 30 calendar days. */
export const YOUTUBE_API_RETENTION_DAYS = 30;

export type EnrichJob = { jobId: string; workspaceId: string; platform: CreatorPlatform; handle: string; canonicalUrl: string; requestId: string | null };
export type SavedResult = { kind: "saved"; creatorId: string; outcome: "created" | "refreshed"; assessment: "assessed" | "pending" | "insufficient_data"; profile: StandardProfile };
export type EnrichResult = SavedResult | { kind: "reused"; creatorId: string } | { kind: "unavailable"; code: "PRIVATE_ACCOUNT" | "NOT_FOUND"; message: string };
export type EnrichHooks = { onStep(step: DiscoveryJobStep): Promise<void>; onSaved(tx: TenantTx, result: SavedResult): Promise<void> };
export type ProcessHooks = { onStep?(step: DiscoveryJobStep): Promise<void>; onSaved(tx: TenantTx, result: SavedResult): Promise<void> };

type Deps = {
  db: Db;
  scraper: ProfileScraper;
  storage: ObjectStorage | null;
  llm: Llm;
  encryptionKey: Buffer;
  logger: Logger;
  now?: () => Date;
  /** Fetches a profile photo to copy into storage (injectable for tests). */
  fetchImage?: typeof fetch;
  /**
   * ENRICHMENT_ATTRIBUTE_POLICY (independent of SEARCH_PROFILE). "evidence": niche, country and city are stored from
   * evidence only, with provenance rows; "legacy" (the default when unset, e.g. older tests): the AI's reading.
   */
  attributePolicy?: "evidence" | "legacy";
  /** YouTube policy gates (both off in configuration until the owner confirms the use case; unset = previous behaviour). */
  /** YouTube switches (config); derivedMetrics: median views/ER from YouTube data (owner override 2026-11-04). */
  youtube?: { contentEvidence: boolean; descriptionContacts: boolean; derivedMetrics?: boolean };
  /** Semantic (AI) niche reading for evidence the rules cannot read clearly (NICHE_SEMANTIC; default on when set). */
  semanticNiche?: boolean;
  /**
   * Checks every newly found email at once (format, domain and mail server; nothing is sent; owner, 22 Nov): a creator
   * is never offered for outreach on an address that cannot receive mail. Unset (tests): emails stay unchecked.
   */
  contactChecker?: { check(creatorId: string, workspaceId: string | null): Promise<unknown> };
};

function topTags(p: StandardProfile): string[] {
  const counts = new Map<string, number>();
  for (const post of p.recentPosts) for (const t of post.hashtags) counts.set(t.toLowerCase(), (counts.get(t.toLowerCase()) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t]) => `#${t}`);
}

export function createEnrichmentPipeline(deps: Deps) {
  const now = deps.now ?? (() => new Date());
  const storage = deps.storage;
  const evidencePolicy = deps.attributePolicy === "evidence";
  const youtube = { derivedMetrics: true, ...(deps.youtube ?? { contentEvidence: true, descriptionContacts: true }) };
  const needStorage = (): ObjectStorage => {
    if (!storage) throw new ProviderError(false, "not_configured", "File storage is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)");
    return storage;
  };

  async function readPayload(ref: repo.PayloadRef): Promise<unknown> {
    const bytes = await needStorage().get(RAW_PAYLOAD_BUCKET, ref.storageKey);
    if (!bytes) throw new Error(`archived payload ${ref.id} is missing from storage`);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  /** Best effort: platform photo links expire within days, so a copy is kept; failure keeps the initials avatar. */
  async function copyAvatar(p: StandardProfile, canonicalUrl: string): Promise<{ url: string; key: string } | null> {
    if (!p.avatarUrl || !storage) return null;
    try {
      const image = await fetchAvatar(p.avatarUrl, deps.fetchImage ?? fetch);
      if (!image) return null;
      const key = `${p.platform}/${sha256Hex(canonicalUrl).slice(0, 32)}.${image.ext}`;
      await storage.put(AVATAR_BUCKET, key, image.bytes, image.contentType);
      return { url: storage.publicUrl(AVATAR_BUCKET, key), key };
    } catch (err) {
      deps.logger.warn({ err, canonicalUrl }, "could not copy the profile photo; keeping the initials avatar");
      return null;
    }
  }

  async function assess(p: StandardProfile, report: SignalReport, ctx: { jobId?: string; workspaceId?: string }): Promise<{ value: Assessment; model: string } | null> {
    const niches = await deps.db.withSystem((tx) => activeNiches(tx));
    try {
      const { assessment, model } = await assessCreator({ llm: deps.llm, report, profile: p, nicheLabels: niches, ctx });
      return { value: assessment, model };
    } catch (err) {
      deps.logger.warn({ err, handle: p.handle }, "creator assessment failed; saving the data and assessing again in the background");
      return null;
    }
  }

  /**
   * Evidence-based attributes; when the rules cannot read the niche clearly, a semantic reading replaces theirs. YouTube
   * text is never sent for it while the YouTube policy gate is off.
   */
  async function deriveWithSemantics(p: StandardProfile, a: Assessment | null, ctx: { jobId?: string; workspaceId?: string }, o: { rulesOnly?: boolean } = {}) {
    const permitted = p.platform !== "youtube" || youtube.contentEvidence;
    const d = deriveAttributes(p, a, { usePostText: permitted });
    if (!deps.semanticNiche || d.niche.clear || !permitted || o.rulesOnly) return d;
    // Under 100K followers posts are not read for the niche (execution directive 2026-11-04): the semantic reading then
    // sees the bio/About only, and only when the bio names something to interpret (an unclear or negated mention).
    const postsReadable = (p.followers ?? 0) >= POST_NICHE_MIN_FOLLOWERS;
    if (!postsReadable && d.niche.source !== "bio_identified") return d;
    const input = postsReadable ? d.niche.semanticInput : { ...d.niche.semanticInput, posts: [] };
    const sem = await semanticNiche({ llm: deps.llm, input, rulesMain: d.niche.main, ctx });
    return sem ? withSemanticNiche(d, sem, { bioOnly: !postsReadable }) : d;
  }

  const minorReasonFor = (p: StandardProfile, a: Assessment | null): string | null =>
    minorByRules([p.bio, ...p.recentPosts.map((x) => x.caption)], now()) ?? (a?.minorSigns.likely ? `AI: ${a.minorSigns.reason || "content suggests the creator may be under 18"}`.slice(0, 300) : null);

  /** One stored file and index row per profile, so erasure and reassessment can find a creator's own data (spec §4.2). */
  async function archive(job: EnrichJob, provider: "apify" | "youtube", raw: unknown): Promise<string> {
    const settings = await deps.db.withSystem((tx) => repo.getEnrichmentSettings(tx));
    const store = needStorage();
    const body = JSON.stringify(raw);
    const t = now();
    const key = `${job.platform}/${t.getUTCFullYear()}/${String(t.getUTCMonth() + 1).padStart(2, "0")}/${job.jobId}-${sha256Hex(job.canonicalUrl).slice(0, 16)}.json`;
    await store.put(RAW_PAYLOAD_BUCKET, key, body, "application/json");
    return deps.db.withSystem((tx) =>
      repo.insertRawPayload(tx, {
        provider,
        platform: job.platform,
        canonicalUrl: job.canonicalUrl,
        jobId: job.jobId,
        storageKey: key,
        bytes: Buffer.byteLength(body),
        sha256: sha256Hex(body),
        // YouTube API data may be kept at most 30 days (DATA-004); other sources follow the retention setting.
        deleteAfter: new Date(t.getTime() + (provider === "youtube" ? Math.min(settings.rawRetentionDays, YOUTUBE_API_RETENTION_DAYS) : settings.rawRetentionDays) * 86_400_000),
      }),
    );
  }

  async function archived(jobId: string, canonicalUrl: string): Promise<{ payloadId: string; raw: unknown } | null> {
    const ref = await deps.db.withSystem((tx) => repo.payloadForJobProfile(tx, jobId, canonicalUrl));
    return ref ? { payloadId: ref.id, raw: await readPayload(ref) } : null;
  }

  /** Reuses retained source evidence for a known profile; never fetches a provider as a side effect. */
  async function profileForUrl(canonicalUrl: string): Promise<{ profile: StandardProfile; fetchedAt: Date } | null> {
    const known = await deps.db.withSystem((tx) => repo.findProfileByUrl(tx, canonicalUrl));
    if (!known) return null;
    const ref = await deps.db.withSystem((tx) => repo.latestPayloadForCreator(tx, known.creatorId));
    if (!ref || ref.canonicalUrl !== canonicalUrl || ref.deleteAfter <= now()) return null;
    const settings = await deps.db.withSystem((tx) => repo.getEnrichmentSettings(tx));
    let handle: string;
    try {
      handle = decodeURIComponent(new URL(canonicalUrl).pathname.split("/").filter(Boolean).at(-1) ?? "").replace(/^@/, "");
    } catch {
      return null;
    }
    const standardized = standardize(ref.platform, handle, await readPayload(ref), { maxPosts: ref.platform === "tiktok" ? settings.tiktokRecentVideos : settings.recentPosts });
    return standardized.kind === "ok" ? { profile: standardized.profile, fetchedAt: ref.fetchedAt } : null;
  }

  /**
   * Steps after fetching (spec 4A §5.1 steps 3–5) for one profile whose response is already archived. `system`: a
   * scheduled source refresh (YouTube retention) with no workspace: the stored data and the rule-based attributes are
   * renewed, no AI call is made and no new assessment is requested (the current one is kept).
   */
  async function processProfile(job: EnrichJob, payloadId: string, raw: unknown, hooks: ProcessHooks, o: { system?: boolean; assess?: boolean; expectedCreatorId?: string } = {}): Promise<EnrichResult> {
    const settings = await deps.db.withSystem((tx) => repo.getEnrichmentSettings(tx));
    // Erased creators stay out, whichever path reaches here (sub-project 4B D9).
    if ((await deps.db.withSystem((tx) => suppressedUrls(tx, [job.canonicalUrl]))).size > 0) {
      return { kind: "unavailable", code: "NOT_FOUND", message: "We couldn't find this account. Check the link and try again." };
    }
    await hooks.onStep?.("cleaning");
    const std = standardize(job.platform, job.handle, raw, { maxPosts: job.platform === "tiktok" ? settings.tiktokRecentVideos : settings.recentPosts });
    if (std.kind === "private" || std.kind === "not_found") {
      // A stored profile's availability moves only on this evidence (lifecycle.ts): one "not found" is not a removal.
      await deps.db.withSystem((tx) => recordAvailability(tx, { canonicalUrl: job.canonicalUrl, observed: std.kind === "private" ? "private" : "not_found", source: "enrichment", reason: `The provider reported the profile ${std.kind === "private" ? "private" : "not found"}`, now: now() }));
      return std.kind === "private"
        ? { kind: "unavailable", code: "PRIVATE_ACCOUNT", message: "This account is private, so we can't assess it." }
        : { kind: "unavailable", code: "NOT_FOUND", message: "We couldn't find this account. Check the link and try again." };
    }
    const p = std.profile;
    if (o.expectedCreatorId) {
      const owner = await deps.db.withSystem((tx) => repo.findProfileByUrl(tx, job.canonicalUrl));
      if (!owner || owner.creatorId !== o.expectedCreatorId) throw new Error("Manually linked profile ownership changed before enrichment");
    }
    const avatar = await copyAvatar(p, job.canonicalUrl);
    await hooks.onStep?.("assessing");
    const known = await deps.db.withSystem((tx) => repo.findProfileByUrl(tx, job.canonicalUrl));
    const previous = known ? await deps.db.withSystem((tx) => repo.latestMetrics(tx, known.profileId)) : null;
    const report = measureSignals(p, previous, { benchmarks: settings.engagementBenchmarks, minPostsForScore: settings.minPostsForScore, growthMinDays: settings.growthMinDays, scoreBand: settings.scoreBand }, now());
    const foreign = youtubeDeclaredForeign(p);
    const noAi = (o.system === true && o.assess !== true) || foreign;
    if (foreign) deps.logger.info({ canonicalUrl: job.canonicalUrl, country: p.country }, "YouTube channel declares a non-Pakistani country: saved without an AI assessment");
    const assessment = noAi ? null : await assess(p, report, { jobId: job.jobId, ...(o.system ? {} : { workspaceId: job.workspaceId }) });
    const attributes = evidencePolicy ? await deriveWithSemantics(p, assessment?.value ?? null, { jobId: job.jobId, workspaceId: job.workspaceId }, { rulesOnly: noAi }) : undefined;
    await hooks.onStep?.("saving");
    const input = (): repo.SaveInput => ({
        profile: p,
        canonicalUrl: job.canonicalUrl,
        payloadId,
        metrics: profileMetrics(p),
        report,
        assessment,
        modelVersion: settings.modelVersion,
        minorReason: minorReasonFor(p, assessment?.value ?? null),
        contacts: p.platform === "youtube" && !youtube.descriptionContacts ? [] : extractContacts(p),
        links: extractLinks(p, job.canonicalUrl),
        avatar,
        tags: topTags(p),
        encryptionKey: deps.encryptionKey,
        requestId: job.requestId,
        ...(o.expectedCreatorId ? { expectedCreatorId: o.expectedCreatorId } : {}),
        ...(attributes ? { attributes } : {}),
        ...(noAi ? { keepAssessment: true } : {}),
        performance: contentPerformance(p, { youtubeDerived: youtube.derivedMetrics }),
      });
    const out: SavedResult = o.system
      ? await deps.db.withSystem(async (tx) => {
          const saved = await repo.saveEnrichment(tx, input());
          return { kind: "saved", creatorId: saved.creatorId, outcome: saved.created ? "created" : "refreshed", assessment: saved.assessment, profile: p };
        })
      : await deps.db.withWorkspace(job.workspaceId, async (tx) => {
          const saved = await repo.saveEnrichment(tx, input());
          const result: SavedResult = { kind: "saved", creatorId: saved.creatorId, outcome: saved.created ? "created" : "refreshed", assessment: saved.assessment, profile: p };
          await hooks.onSaved(tx, result);
          return result;
        });
    await deps.db.withSystem((tx) => recordAvailability(tx, { canonicalUrl: job.canonicalUrl, observed: "found", source: "enrichment", reason: "The provider returned the profile", now: now() }));
    if (deps.contactChecker && out.kind === "saved") {
      // Best effort: a failed lookup leaves the email unchecked for the next attempt and never fails the saved profile.
      await deps.contactChecker.check(out.creatorId, o.system ? null : job.workspaceId).catch((err: unknown) => deps.logger.warn({ err, creatorId: out.creatorId }, "new contact emails not checked"));
    }
    return out;
  }

  async function enrich(job: EnrichJob, hooks: EnrichHooks): Promise<EnrichResult> {
    const settings = await deps.db.withSystem((tx) => repo.getEnrichmentSettings(tx));
    await hooks.onStep("fetching");
    const known = await deps.db.withSystem((tx) => repo.findProfileByUrl(tx, job.canonicalUrl));
    const own = await archived(job.jobId, job.canonicalUrl);
    // Fresh data from any workspace's job a few minutes ago is reused, and this job is refunded (spec D10).
    if (!own && known?.lastScrapedAt && now().getTime() - known.lastScrapedAt.getTime() < settings.reuseWindowMinutes * 60_000) {
      return { kind: "reused", creatorId: known.creatorId };
    }
    if (own) return processProfile(job, own.payloadId, own.raw, hooks); // a retry: Apify is never paid twice
    const scraped = await deps.scraper.fetchProfile({ platform: job.platform, handle: job.handle, ctx: { workspaceId: job.workspaceId, jobId: job.jobId, requestId: job.requestId } });
    await hooks.onStep("archiving");
    return processProfile(job, await archive(job, scraped.provider, scraped.raw), scraped.raw, hooks);
  }

  /**
   * Scheduled refresh of a profile MUSHIN already stores (YouTube retention, 20-day target): fetches it again through the
   * same provider path, archives the answer (deleted after 30 days for YouTube) and saves it as a system refresh. The
   * stored fetch time moves only when the save succeeds; a failed fetch throws and leaves the deadline where it was.
   */
  async function refreshKnown(target: { platform: CreatorPlatform; handle: string; canonicalUrl: string }): Promise<EnrichResult> {
    const job: EnrichJob = { jobId: randomUUID(), workspaceId: "", platform: target.platform, handle: target.handle, canonicalUrl: target.canonicalUrl, requestId: null };
    const scraped = await deps.scraper.fetchProfile({ platform: job.platform, handle: job.handle, ctx: { workspaceId: null, jobId: job.jobId, requestId: null } });
    return processProfile(job, await archive(job, scraped.provider, scraped.raw), scraped.raw, { onSaved: async () => {} }, { system: true });
  }

  /** Staff-triggered single-profile refresh, pinned to its reviewed creator. It cannot create or merge creators. */
  async function enrichManualSocialLink(target: { creatorId: string; platform: CreatorPlatform; handle: string; canonicalUrl: string }): Promise<EnrichResult> {
    const job: EnrichJob = { jobId: randomUUID(), workspaceId: "", platform: target.platform, handle: target.handle, canonicalUrl: target.canonicalUrl, requestId: null };
    const owner = await deps.db.withSystem((tx) => repo.findProfileByUrl(tx, target.canonicalUrl));
    if (!owner || owner.creatorId !== target.creatorId) throw new Error("Manually linked profile is no longer attached to the reviewed creator");
    const scraped = await deps.scraper.fetchProfile({ platform: job.platform, handle: job.handle, ctx: { workspaceId: null, jobId: job.jobId, requestId: null } });
    const payloadId = await archive(job, scraped.provider, scraped.raw);
    return processProfile(job, payloadId, scraped.raw, { onSaved: async () => {} }, { system: true, assess: true, expectedCreatorId: target.creatorId });
  }

  /** Re-runs signals and the AI from the archived response (after an AI failure). Throws so the queue retries. */
  async function reassess(creatorId: string): Promise<"assessed" | "missing"> {
    const settings = await deps.db.withSystem((tx) => repo.getEnrichmentSettings(tx));
    const ref = await deps.db.withSystem((tx) => repo.latestPayloadForCreator(tx, creatorId));
    // A payload past its delete-after date is never read again, even before the purge removes it (YouTube: 30 days).
    if (!ref || ref.deleteAfter <= now()) return "missing";
    const handle = ref.canonicalUrl.split("/").pop() ?? "";
    const std = standardize(ref.platform, handle, await readPayload(ref), { maxPosts: ref.platform === "tiktok" ? settings.tiktokRecentVideos : settings.recentPosts });
    if (std.kind !== "ok") return "missing";
    const known = await deps.db.withSystem((tx) => repo.findProfileByUrl(tx, ref.canonicalUrl));
    const history = known ? await deps.db.withSystem((tx) => repo.latestMetrics(tx, known.profileId)) : null;
    // The latest snapshot is the one this payload produced; growth compares against an older one only.
    const previous = history && history.capturedAt.getTime() < ref.fetchedAt.getTime() - 60_000 ? history : null;
    const report = measureSignals(std.profile, previous, { benchmarks: settings.engagementBenchmarks, minPostsForScore: settings.minPostsForScore, growthMinDays: settings.growthMinDays, scoreBand: settings.scoreBand }, now());
    const niches = await deps.db.withSystem((tx) => activeNiches(tx));
    const { assessment, model } = await assessCreator({ llm: deps.llm, report, profile: std.profile, nicheLabels: niches });
    await deps.db.withSystem((tx) => repo.saveReassessment(tx, creatorId, assessment, report, settings.modelVersion, model, minorReasonFor(std.profile, assessment), { evidenceNiches: evidencePolicy }));
    return "assessed";
  }

  /** Spec D5: archived responses are deleted after the retention period (files first, then the index rows). */
  async function purgeExpiredPayloads(): Promise<number> {
    let total = 0;
    for (;;) {
      const batch = await deps.db.withSystem((tx) => repo.expiredPayloads(tx, now(), 200));
      if (batch.length === 0) return total;
      await needStorage().remove(RAW_PAYLOAD_BUCKET, batch.map((b) => b.storageKey));
      await deps.db.withSystem((tx) => repo.deletePayloadRows(tx, batch.map((b) => b.id)));
      total += batch.length;
    }
  }

  async function ensureBuckets(): Promise<void> {
    if (!storage) return;
    await storage.ensureBucket(RAW_PAYLOAD_BUCKET, { public: false });
    await storage.ensureBucket(AVATAR_BUCKET, { public: true });
  }

  return { enrich, archive, archived, profileForUrl, processProfile, refreshKnown, enrichManualSocialLink, reassess, purgeExpiredPayloads, ensureBuckets, storage };
}

export type EnrichmentPipeline = ReturnType<typeof createEnrichmentPipeline>;
