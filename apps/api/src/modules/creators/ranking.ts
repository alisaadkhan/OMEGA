import type { CreatorCard, SearchFilters } from "@mushin/contracts";
import { creatorTopics, displayNiches } from "./topics";
import type { SystemTx, TenantTx } from "@mushin/db";
import * as repo from "./repository";
import { hasCollabRoute } from "./contact-routes";
import { contactAvailability, fitLabel, fitScore, freshnessOf, isContactable, nameKey } from "./rules";
import { DEFAULT_SOURCE_POLICY, restrictsDerived, type SourcePolicy } from "./source-policy";
import { hasUsableEmail, hasUsablePhone } from "./visibility";

type Tx = TenantTx | SystemTx;


/**
 * A search for someone by name finds them first (SRS REQ-02.03, relevance to the query): 0 = name or handle is the search,
 * 1 = starts with a search of two or more words, 2 = everyone else. One-word topic searches ("fashion") keep fit order.
 */
function nameTier(text: string, name: string, handle: string): number {
  // A few typed letters (owner, 22 Nov): creators whose name or handle starts with them come first.
  const typed = text.trim().toLowerCase();
  if (typed && typed.length <= 3 && !/\s/.test(typed)) {
    const words = [...name.toLowerCase().split(/[^\p{L}\p{N}]+/u), handle.toLowerCase().replace(/^@/, "")];
    return words.some((w) => w && w.startsWith(typed)) ? 1 : 2;
  }
  const q = nameKey(text);
  if (!q) return 2;
  const keys = [nameKey(name), nameKey(handle)];
  if (keys.includes(q)) return 0;
  if (text.trim().split(/\s+/).length >= 2 && keys.some((k) => k.startsWith(q))) return 1;
  return 2;
}

/** Brain 1's cards and order (spec D2 of sub-project 3); live results use the same scoring (sub-project 4B D5). */
/**
 * The relevance tier (0–10) of a topic-aware score (postgres-search relevanceSql: 0.95 × tier + 0.05 × word rank), so a
 * creator whose niche and content both say the subject is never ranked below one that only mentions it.
 */
export const relevanceTier = (score: number): number => Math.floor((score / 0.95) * 10 + 1e-6);

export function toCards(rows: repo.CardRow[], req: { text: string; filters: SearchFilters }, settings: repo.SearchSettings, now: Date, relevance: Map<string, number>, policy: SourcePolicy = DEFAULT_SOURCE_POLICY, o: { byRelevance?: boolean; emailFirst?: boolean; customerSearchEligible?: boolean } = {}): CreatorCard[] {
  const tier = new Map(rows.map((r) => [r.id, nameTier(req.text, r.displayName, r.primaryHandle)]));
  const rel = (id: string) => (o.byRelevance ? relevanceTier(relevance.get(id) ?? 0) : 0);
  const email = new Map(rows.map((r) => [r.id, o.emailFirst ? hasUsableEmail(r.contactStates) : false]));
  const tierFor = (followers: number | null): CreatorCard["creatorTier"] => followers === null ? null : followers >= 1_000_000 ? "celebrity_mega" : followers >= 100_000 ? "macro" : followers >= 50_000 ? "mid_tier" : followers >= 10_000 ? "micro" : followers >= 1_000 ? "nano" : "emerging";
  return rows
    .map((r) => {
      const followersFreshness = freshnessOf(r.followersUpdatedAt, now, settings.fresh);
      // Derived metrics of restricted sources are neither shown nor used for the score (DATA-004).
      const restricted = restrictsDerived(r.primaryPlatform, policy);
      const engagementRate = restricted ? null : r.engagementRate;
      const authenticityScore = restricted ? null : r.authenticityScore;
      const score = fitScore(
        { textScore: req.text ? (relevance.get(r.id) ?? 0) : null, followers: r.followers, engagementRate, platform: r.primaryPlatform, authenticityScore, followersFreshness },
        req.filters,
        settings.weights,
      );
      return {
        id: r.id,
        displayName: r.displayName,
        handle: r.primaryHandle,
        platform: r.primaryPlatform,
        avatarUrl: r.avatarUrl,
        city: r.city,
        country: r.country,
        niches: r.niches,
        primaryNiche: r.primaryNiche,
        nicheLabels: displayNiches(r.niches, creatorTopics({ niches: r.niches, displayName: r.displayName, handle: r.primaryHandle, tags: r.tags, bios: r.bios ?? [] })),
        nicheSource: r.nicheSource,
        nichePostsAssessed: r.nichePostsAssessed,
        tags: r.tags,
        verified: r.verified,
        ...(o.customerSearchEligible ? { provenCreator: true, approachable: true } : {}),
        creatorTier: tierFor(r.followers),
        followers: r.followers,
        engagementRate,
        engagementNote: engagementRate !== null ? null : restricted ? ("policy_restricted" as const) : ("insufficient_posts" as const),
        authenticityScore,
        fakeFollowerPct: restricted ? null : r.fakeFollowerPct,
        typicalViews: restricted || r.medianViews === null ? null : Math.round(r.medianViews),
        ratePerVideoPkr: r.ratePerVideoPkr ?? null,
        bioLinks: [],
        platforms: (r.platforms ?? []).map((pr) => {
          const off = restrictsDerived(pr.platform, policy);
          const er = off ? null : pr.engagementRate === null ? null : Number(pr.engagementRate);
          return {
            platform: pr.platform,
            handle: pr.handle,
            verified: pr.verified === true,
            followers: pr.followers,
            engagementRate: er,
            engagementNote: er !== null ? null : off ? ("policy_restricted" as const) : ("insufficient_posts" as const),
            typicalViews: off || pr.medianViews === null ? null : Math.round(Number(pr.medianViews)),
            checkedAt: pr.checkedAt === null ? null : new Date(pr.checkedAt).toISOString(),
          };
        }),
        hasContact: isContactable(contactAvailability(r.contactStates)),
        hasEmail: hasUsableEmail(r.contactStates),
        hasPhone: hasUsablePhone(r.contactStates),
        // Same state as the profile: card rows never include a possible minor (VISIBLE).
        contactAvailability: contactAvailability(r.contactStates, { collabRoute: hasCollabRoute(r.bios ?? []) }),
        followersFreshness,
        fitScore: score,
        fitLabel: fitLabel(score, settings.labels),
        eligibility: cardEligibility(r.eligibility),
      };
    })
    // Recheck reachability from the live contact summary: a just-suppressed/deleted email cannot leak from a stale index.
    .filter((card) => !o.customerSearchEligible || card.hasEmail)
    // An unknown count cannot satisfy an explicit numeric follower filter.
    .filter((card) => (req.filters.followersMin === undefined && req.filters.followersMax === undefined) || card.followers !== null)
    // A by-name match first; then (topic searches, 18 Nov) how relevant the creator is: relevance is never traded for
    // reach or engagement; then creators with a usable email (owner, 22 Nov); then (owner, 16 Nov) any contact.
    .sort((a, b) => (tier.get(a.id) ?? 2) - (tier.get(b.id) ?? 2) || rel(b.id) - rel(a.id) || Number(email.get(b.id) ?? false) - Number(email.get(a.id) ?? false) || Number(b.hasContact) - Number(a.hasContact) || b.fitScore - a.fitScore || (a.followers === null ? 1 : b.followers === null ? -1 : b.followers - a.followers) || a.id.localeCompare(b.id));
}

/** Cards for a live run's creators: hidden creators are left out (card rows apply the visibility rule); the AI already judged relevance, so text counts as matched. */
export async function rankCards(tx: Tx, ids: string[], filters: SearchFilters, now: Date, policy: SourcePolicy = DEFAULT_SOURCE_POLICY, requireSearchEligible = false): Promise<CreatorCard[]> {
  if (ids.length === 0) return [];
  const settings = await repo.getSearchSettings(tx);
  return toCards(await repo.cardRows(tx, ids, requireSearchEligible), { text: "", filters }, settings, now, new Map(), policy, { customerSearchEligible: requireSearchEligible });
}

/** The customer-facing part of a creator's eligibility (no per-profile detail). */
export function cardEligibility(e: repo.CardRow["eligibility"]): CreatorCard["eligibility"] {
  return { eligible: e.eligible, version: e.version, reasons: e.reasons, qualifyingPlatforms: e.qualifyingPlatforms, flags: e.flags };
}
