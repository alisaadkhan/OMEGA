import { sql } from "drizzle-orm";
import { AppError, decryptSecret } from "@mushin/core";
import { CREATOR_AGREEMENT_VERSION, type ClaimLinkPreview, type CreatorClaim, type CreatorStudio } from "@mushin/contracts";
import type { Db, SystemTx } from "@mushin/db";
import type { ObjectStorage } from "@mushin/integrations";
import { handleFromCanonical, normalizeCatalogProfileUrl } from "../creators/index";
import { rateLimitError, type RateLimiter } from "../../rate-limit/types";
import { hashClaimToken, isVerified, maskEmail, newClaimToken, sha256Hex, tier1Decision, type VerificationMethod } from "./claim-state";
import { followerBand, handleSkeleton, isLookalike } from "./handles";
import { promoteDrafts, type PortalCtx } from "./portal-data";
import * as repo from "./repository";
import type { SocialVerificationAdapter } from "./verification";

export const PROOF_BUCKET = "creator-proofs";
export type Identity = { userId: string; email: string };
export type ClaimDeps = {
  db: Db;
  limiter: RateLimiter;
  storage: ObjectStorage | null;
  encryptionKey: Buffer;
  appUrl: string;
  bioFetch: boolean;
  oauth: Partial<Record<"instagram" | "tiktok" | "youtube" | "facebook", SocialVerificationAdapter>>;
  reindex: (creatorIds: string[]) => Promise<void>;
};

const MAX_TOKEN_ATTEMPTS = 3;

/**
 * A different listed handle that reads the same as this profile's (parody / impersonation). Checked fresh on every
 * automatic path, never read from a stored reason that a later step could overwrite (security review, 26 Dec).
 */
async function lookalikeOf(tx: SystemTx, p: { id: string; platform: string; handle: string }): Promise<string | null> {
  if (handleSkeleton(p.handle).length < 3) return null;
  return (await repo.listedHandles(tx, p.platform, p.id)).find((h) => isLookalike(h, p.handle)) ?? null;
}

export function createClaimCore(d: ClaimDeps) {
  /**
   * One claim start at a time per account and profile (security review, 29 Dec): without it, simultaneous starts by one
   * person all saw "no claim yet" and each counted against the profile's budget, so one person could use it up.
   */
  async function lockAccountProfile(tx: SystemTx, accountId: string, profileId: string): Promise<void> {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`claim:${accountId}:${profileId}`}, 0))`);
  }

  /** Inside an open transaction pass `tx`: the hit is counted on it, never on a second pooled connection (29 Dec). */
  async function limit(keys: string[], tx?: SystemTx): Promise<void> {
    for (const key of keys) {
      const r = tx && d.limiter.limitIn ? await d.limiter.limitIn(tx, "claim", key) : await d.limiter.limit("claim", key);
      if (!r.allowed) throw rateLimitError(r.retryAfterSeconds);
    }
  }

  /** The sign-in email counts only when the identity provider confirmed it and it is still the account's email (0089). */
  async function confirmedEmail(tx: SystemTx, userId: string): Promise<string | null> {
    const [u] = await tx.execute<{ email: string | null }>(sql`select creator.user_confirmed_email(${userId}) email`);
    return u?.email ?? null;
  }

  async function requireAccount(tx: SystemTx, userId: string): Promise<repo.AccountRow> {
    const a = await repo.accountOf(tx, userId);
    if (!a || !a.agreement_version) throw new AppError("CONFLICT", "Accept the Creator Agreement to start.", { reason: "agreement_required" });
    if (a.status !== "active") throw new AppError("FORBIDDEN", "This creator account is suspended. Contact MUSHIN support.");
    return a;
  }

  function view(c: repo.ClaimRow, hasAnchor: boolean): CreatorClaim {
    const done = isVerified(c.state) || c.state === "disputed_claim" || c.state === "suspended";
    const blocked = c.protected_minor ? "MUSHIN staff review this account before it can be claimed." : null;
    const adapter = d.oauth[c.platform];
    const opt = (method: VerificationMethod, available: boolean, note: string | null) => ({ method, available: !done && !blocked && available, note: blocked ?? note });
    return {
      id: c.id, profileId: c.profile_id, platform: c.platform, handle: c.handle, url: c.canonical_url, displayName: c.display_name, avatarUrl: c.avatar_url,
      followerBand: followerBand(c.followers), relationship: c.relationship, state: c.state, method: c.method, stateReason: c.state_reason,
      isAnchor: c.state === "verified_anchor" && c.anchor_claim_id === null,
      openCode: c.open_code_method && c.open_code_expires ? { method: c.open_code_method, expiresAt: new Date(c.open_code_expires).toISOString() } : null,
      options: [
        opt("tier1_email", false, "Open the claim link from MUSHIN's email to your business address."),
        opt("tier2_oauth", !adapter?.unavailable(), adapter?.unavailable() ?? "Sign-in for this platform is not available yet."),
        // Re-checkable after a one-way result: the creator may add the link back and check again (security review, 26 Dec).
        opt("tier3a_anchor_link", hasAnchor && c.anchor_claim_id === null && (c.state === "linked_pending" || (c.state === "pending_review" && c.state_reason === "anchor_link_one_way")), hasAnchor ? null : "Verify one account first; then link back to it from the other accounts' bios."),
        opt("tier3b_dm", true, null),
        opt("tier3c_bio_code", true, d.bioFetch ? null : "MUSHIN staff check your bio after you add the code."),
        opt("tier3d_screenshot", d.storage !== null, d.storage ? null : "Screenshot upload is not available on this server."),
      ],
      updatedAt: new Date(c.updated_at).toISOString(),
    };
  }

  async function ctxFor(tx: SystemTx, a: repo.AccountRow): Promise<PortalCtx> {
    const claims = await repo.claimsOf(tx, a.id);
    const anchor = claims.find((c) => c.relationship === "owner" && c.state === "verified_anchor") ?? null;
    const open = claims.filter((c) => c.state !== "rejected").sort((x, y) => y.created_at.localeCompare(x.created_at))[0] ?? null;
    return {
      accountId: a.id, userId: a.user_id, draftClaimId: anchor?.id ?? open?.id ?? null, creatorId: anchor && !anchor.protected_minor ? anchor.creator_id : null,
      profiles: claims.filter((c) => c.state !== "rejected").map((c) => ({ profileId: c.profile_id, platform: c.platform, handle: c.handle, verified: isVerified(c.state), owner: c.relationship === "owner" })),
    };
  }

  /**
   * The one place a claim becomes verified. The social account's row is locked first, so two people verifying the same
   * account at once are serialised: the second finds the first's verified claim and becomes a dispute, never a second
   * owner. Protected minors never verify automatically. Returns the creators to re-index.
   */
  async function verify(tx: SystemTx, c: repo.ClaimRow, method: VerificationMethod, proof: { evidenceUrl?: string | null; platformAccountId?: string | null; subjectHash?: string | null; reviewedBy?: string | null }): Promise<{ outcome: "verified" | "auto_verified" | "disputed" | "pending_review"; reindex: string[] }> {
    await tx.execute(sql`select id from gcp.creator_profiles where id = ${c.profile_id} for update`);
    // A claim staff froze, rejected or found disputed verifies only by a staff decision (c was read under a row lock).
    if (!proof.reviewedBy && (c.state === "suspended" || c.state === "rejected" || c.state === "disputed_claim")) throw new AppError("CONFLICT", "MUSHIN staff are reviewing this claim.");
    if (c.protected_minor && !proof.reviewedBy) {
      if (c.state !== "pending_review") await repo.moveClaim(tx, c.id, "pending_review", { reason: "protected_minor" });
      await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method, result: "blocked_minor" });
      return { outcome: "pending_review", reindex: [] };
    }
    // An account managed for a creator, or a handle that reads like another listed one, verifies only by a staff decision:
    // a bio code or a platform sign-in proves control of the account, not whose it is (security review, 26 Dec).
    if (!proof.reviewedBy) {
      const similar = c.relationship === "owner" ? await lookalikeOf(tx, { id: c.profile_id, platform: c.platform, handle: c.handle }) : null;
      if (c.relationship !== "owner" || similar || c.state_reason === "lookalike_handle") {
        const reason = c.relationship !== "owner" ? "manager_request" : "lookalike_handle";
        if (c.state !== "pending_review") await repo.moveClaim(tx, c.id, "pending_review", { reason });
        await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method, result: "pending_review", detail: similar ? `Reads like @${similar}` : reason });
        return { outcome: "pending_review", reindex: [] };
      }
    }
    if (c.relationship === "owner" && (await repo.otherVerifiedOwner(tx, c.profile_id, c.account_id))) {
      await repo.moveClaim(tx, c.id, "disputed_claim", { reason: "another_verified_owner" });
      await repo.securityEvent(tx, { kind: "claim_conflict", profileId: c.profile_id, claimId: c.id });
      await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method, result: "conflict" });
      return { outcome: "disputed", reindex: [] };
    }
    await repo.addProof(tx, { claimId: c.id, method, ...proof });
    const anchor = await repo.verifiedAnchor(tx, c.account_id);
    await repo.moveClaim(tx, c.id, "verified_anchor", { method, anchorClaimId: null });
    await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method, result: proof.reviewedBy ? "approved" : "passed", sourceUrl: proof.evidenceUrl ?? null, reviewedBy: proof.reviewedBy ?? null });
    // Only the creator's own accounts join their creator; an account managed for a client stays the client's (security review).
    const home = c.relationship === "owner" && anchor && anchor.id !== c.id ? anchor.creator_id : null;
    const reindex = await repo.settleVerifiedProfile(tx, c.profile_id, home, c.account_id);
    const account = await tx.execute<repo.AccountRow>(sql`select * from creator.accounts where id = ${c.account_id}`);
    if (account[0]) await promoteDrafts(tx, await ctxFor(tx, account[0]));
    return { outcome: "verified" as const, reindex };
  }

  return { limit, lockAccountProfile, confirmedEmail, requireAccount, view, ctxFor, verify };
}
export type ClaimCore = ReturnType<typeof createClaimCore>;

export function createClaimService(d: ClaimDeps, core: ClaimCore = createClaimCore(d)) {
  const after = async (ids: string[]) => { if (ids.length > 0) await d.reindex([...new Set(ids)]); };

  async function studio(id: Identity): Promise<CreatorStudio> {
    return d.db.withSystem(async (tx) => {
      const a = await repo.accountOf(tx, id.userId);
      if (!a) return { account: null, agreementVersion: CREATOR_AGREEMENT_VERSION, claims: [], verified: false, creatorId: null, protectedMinor: false, completeness: { percent: 0, missing: ["claim"] }, reliability: { completedDeals: 0, responseTimeHours: null, onTimeDeliveryPct: null, completionRatePct: null }, unreadMessages: 0 };
      const claims = await repo.claimsOf(tx, a.id);
      const anchor = claims.find((c) => c.relationship === "owner" && c.state === "verified_anchor") ?? null;
      const ctx = await core.ctxFor(tx, a);
      const [pub] = ctx.creatorId ? await tx.execute<{ bio: string | null; languages: string[]; niches: string[] }>(sql`select bio, languages, niches from creator.public_profiles where creator_id = ${ctx.creatorId}`) : [];
      const [rates] = ctx.creatorId ? await tx.execute<{ n: number }>(sql`select jsonb_array_length(tiers)::int n from creator.rate_cards where creator_id = ${ctx.creatorId}`) : [];
      const [items] = ctx.creatorId ? await tx.execute<{ n: number }>(sql`select count(*)::int n from creator.portfolio_items where creator_id = ${ctx.creatorId}`) : [];
      const [demo] = await tx.execute<{ n: number }>(sql`select count(*)::int n from creator.demographics where account_id = ${a.id}`);
      const missing = [
        ...(anchor ? [] : ["verification"]), ...(pub?.bio ? [] : ["bio"]), ...(pub?.languages?.length ? [] : ["languages"]), ...(pub?.niches?.length ? [] : ["niches"]),
        ...(rates?.n ? [] : ["rates"]), ...(demo?.n ? [] : ["demographics"]), ...(items?.n ? [] : ["portfolio"]),
      ];
      const [unread] = anchor && !anchor.protected_minor ? await tx.execute<{ n: number }>(sql`select creator.creator_unread_count(${anchor.creator_id}) n`) : [];
      return {
        account: { id: a.id, status: a.status, availability: a.availability, agreementVersion: a.agreement_version, notifyClaimAttempts: a.notify_claim_attempts, notifyMessages: a.notify_messages, deletionRequestedAt: a.deletion_requested_at ? new Date(a.deletion_requested_at).toISOString() : null },
        agreementVersion: CREATOR_AGREEMENT_VERSION,
        claims: claims.map((c) => core.view(c, anchor !== null)),
        verified: anchor !== null,
        creatorId: anchor?.creator_id ?? null,
        protectedMinor: anchor?.protected_minor ?? false,
        completeness: { percent: Math.round(((7 - missing.length) / 7) * 100), missing },
        reliability: { completedDeals: 0, responseTimeHours: null, onTimeDeliveryPct: null, completionRatePct: null },
        unreadMessages: unread?.n ?? 0,
      };
    });
  }

  /** What a claim link shows before anything is used up. */
  async function previewLink(id: Identity, token: string, ip: string): Promise<ClaimLinkPreview> {
    await core.limit([`user:${id.userId}`, `ip:${ip}`]);
    return d.db.withSystem(async (tx) => {
      const [t] = await tx.execute<{ profile_id: string; email_hash: string }>(sql`
        select profile_id, email_hash from creator.claim_tokens where token_hash = ${hashClaimToken(token)} and used_at is null and revoked_at is null and expires_at > now()`);
      if (!t) throw new AppError("NOT_FOUND", "This claim link has expired or was already used. Ask MUSHIN for a new one, or claim with another method.");
      const [p] = await tx.execute<{ platform: "instagram" | "tiktok" | "youtube" | "facebook"; handle: string; display_name: string; avatar_url: string | null; followers: number | null }>(sql`
        select p.platform, p.handle, c.display_name, coalesce(p.avatar_url, c.avatar_url) avatar_url, p.followers from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id where p.id = ${t.profile_id}`);
      const [contact] = await tx.execute<{ value_encrypted: string }>(sql`select value_encrypted from gcp.creator_contacts where kind = 'email' and value_hash = ${t.email_hash} limit 1`);
      const masked = contact ? safeMask(contact.value_encrypted, d.encryptionKey) : null;
      const email = await core.confirmedEmail(tx, id.userId);
      const taken = await repo.otherVerifiedOwner(tx, t.profile_id, "00000000-0000-0000-0000-000000000000");
      if (!p) throw new AppError("NOT_FOUND", "This claim link has expired or was already used.");
      return {
        platform: p.platform, handle: p.handle, displayName: p.display_name, avatarUrl: p.avatar_url, followerBand: followerBand(p.followers), maskedEmail: masked,
        emailMatch: email && sha256Hex(email) === t.email_hash ? "match" : "mismatch", alreadyClaimed: taken !== null,
      };
    });
  }

  async function startFromToken(id: Identity, token: string, relationship: "owner" | "authorized_manager", ip: string) {
    await core.limit([`user:${id.userId}`, `ip:${ip}`]);
    const hash = hashClaimToken(token);
    const result = await d.db.withSystem(async (tx) => {
      const a = await core.requireAccount(tx, id.userId);
      const [t] = await tx.execute<{ id: string; profile_id: string; email_hash: string; attempt_count: number }>(sql`
        select id, profile_id, email_hash, attempt_count from creator.claim_tokens
        where token_hash = ${hash} and used_at is null and revoked_at is null and expires_at > now() for update`);
      if (!t) throw new AppError("NOT_FOUND", "This claim link has expired or was already used. Ask MUSHIN for a new one, or claim with another method.");
      const email = await core.confirmedEmail(tx, id.userId);
      const decision = tier1Decision({ loginEmail: email ?? id.email, loginEmailVerified: email !== null, outreachEmailHash: t.email_hash });
      // The owner arriving from their own outreach email is never held back by other people's claims on the profile, and
      // an account that already holds a claim on it counts once (security review, 29 Dec).
      await core.lockAccountProfile(tx, a.id, t.profile_id);
      const held = await repo.existingClaim(tx, a.id, t.profile_id);
      if (!held && !(decision.kind === "instant_tier1" && relationship === "owner")) await core.limit([`profile:${t.profile_id}`], tx);
      const claimId = await repo.insertClaim(tx, { accountId: a.id, profileId: t.profile_id, relationship, linked: false });
      // This person may already hold a claim on the profile (insertClaim returns it). A frozen, rejected or disputed one is
      // staff's to decide: a claim link never moves it, and the link stays unused (security review, 26 Dec).
      const current = await mustClaim(tx, a.id, claimId);
      if (current.state === "suspended" || current.state === "disputed_claim") throw new AppError("CONFLICT", "MUSHIN staff are reviewing this claim.");
      if (current.state === "rejected") throw new AppError("CONFLICT", "This claim was rejected. Contact MUSHIN support.");
      if (isVerified(current.state)) return { claimId, outcome: "verified" as const, reindex: [] as string[] };
      // Decide from the claim as stored (an existing claim keeps its relationship), not from what this request asked for.
      if (decision.kind === "instant_tier1" && current.relationship === "owner") {
        const [used] = await tx.execute<{ profile_id: string }>(sql`select profile_id from creator.consume_claim_token(${hash}, ${a.id})`);
        if (!used) throw new AppError("CONFLICT", "This claim link was just used. Refresh and check your claims.");
        const c = await mustClaim(tx, a.id, claimId);
        const v = await core.verify(tx, c, "tier1_email", {});
        return { claimId, outcome: v.outcome === "pending_review" ? ("unverified" as const) : v.outcome, reindex: v.reindex };
      }
      // Forwarded-outreach trap: a link proves inbox access, not identity. Count the attempt, revoke at the third, and
      // record a notice for the address the outreach went to (logged only; no email is sent).
      const attempts = t.attempt_count + 1;
      await tx.execute(sql`
        update creator.claim_tokens set attempt_count = least(${attempts}, 10), last_attempt_at = now(),
          revoked_at = case when ${attempts} >= ${MAX_TOKEN_ATTEMPTS} then now() else null end,
          revoke_reason = case when ${attempts} >= ${MAX_TOKEN_ATTEMPTS} then 'too_many_attempts' else null end
        where id = ${t.id}`);
      await repo.logAttempt(tx, { accountId: a.id, claimId, profileId: t.profile_id, method: "tier1_email", result: "email_mismatch", detail: decision.kind === "downgrade" ? decision.reason : "manager_request" });
      if (decision.kind === "downgrade" && decision.notifyOriginalAddress) await repo.securityEvent(tx, { kind: "claim_email_mismatch", profileId: t.profile_id, claimId, recipientHash: t.email_hash, detail: { attempts } });
      if (current.relationship === "authorized_manager") {
        // A reason staff are already reviewing (a look-alike, a protected minor) is never replaced.
        if (current.state !== "pending_review") await repo.moveClaim(tx, claimId, "pending_review", { reason: "manager_request" });
        await repo.securityEvent(tx, { kind: "manager_request", profileId: t.profile_id, claimId });
      }
      return { claimId, outcome: "email_mismatch" as const, reindex: [] as string[] };
    });
    await after(result.reindex);
    return result;
  }

  async function startFromUrl(id: Identity, url: string, relationship: "owner" | "authorized_manager", ip: string, relist = false) {
    await core.limit([`user:${id.userId}`, `ip:${ip}`]);
    const parsed = normalizeCatalogProfileUrl(url);
    if (!parsed) throw new AppError("VALIDATION_FAILED", "Paste the link to your Instagram, TikTok, YouTube or Facebook profile.", { field: "url" });
    const result = await d.db.withSystem(async (tx) => {
      const a = await core.requireAccount(tx, id.userId);
      const anchor = await repo.verifiedAnchor(tx, a.id);
      // The do-not-re-add list (owner, 28 Dec): a ban blocks every account, a verified owner too, until the CEO lifts
      // it; a removal the person asked for blocks everyone but its owner, who must already be verified on another
      // account (an unverified account writes nothing) and ask in so many words to be listed again; the account then
      // stays hidden until it is verified too. One answer for every refusal, relist or not.
      const listed = await repo.suppressionOf(tx, parsed.canonicalUrl);
      if (listed.ban || (listed.removal && (relationship !== "owner" || !relist || !anchor))) {
        await repo.securityEvent(tx, { kind: "suppressed_link_refused", detail: { relationship, relist } });
        return { refused: true as const };
      }
      let profile = await repo.profileByUrl(tx, parsed.platform, parsed.canonicalUrl);
      if (profile && ["erased", "removal_requested", "trashed", "merged"].includes(profile.creator_status)) {
        throw new AppError("CONFLICT", "This account cannot be claimed online. Contact MUSHIN support.", { reason: "not_claimable" });
      }
      if (profile && parsed.platformAccountId && profile.canonical_platform_id && profile.canonical_platform_id !== parsed.platformAccountId) {
        throw new AppError("CONFLICT", "That link does not match the account MUSHIN lists. Check the link.", { reason: "canonical_id_mismatch" });
      }
      // Not listed yet: the creator adds it (hidden until verified; MUSHIN collects nothing about it).
      if (!profile) {
        const profileId = await repo.addCreatorProfile(tx, { platform: parsed.platform, canonicalUrl: parsed.canonicalUrl, handle: handleFromCanonical(parsed.canonicalUrl), platformAccountId: parsed.platformAccountId });
        profile = await repo.profileByUrl(tx, parsed.platform, parsed.canonicalUrl);
        if (!profile || profile.id !== profileId) throw new Error("added profile not found");
      }
      if (listed.removal) {
        await repo.recordRelistConsent(tx, { accountId: a.id, profileId: profile.id, urlHash: listed.urlHash });
        await repo.securityEvent(tx, { kind: "relist_consented", profileId: profile.id, detail: { consentVersion: repo.RELIST_CONSENT_VERSION } });
      }
      // Each account counts once per profile, so one person repeating a claim cannot use up the owner's budget (security
      // review), also when the repeats arrive at the same moment (29 Dec: serialised per account and profile first).
      await core.lockAccountProfile(tx, a.id, profile.id);
      const existing = await repo.existingClaim(tx, a.id, profile.id);
      if (existing) return { claimId: existing, outcome: "unverified" as const, reindex: [] as string[] };
      await core.limit([`profile:${profile.id}`], tx);
      const claimId = await repo.insertClaim(tx, { accountId: a.id, profileId: profile.id, relationship, linked: anchor !== null && relationship === "owner" });
      const c = await mustClaim(tx, a.id, claimId);
      if (profile.protected_minor) {
        await repo.moveClaim(tx, claimId, "pending_review", { reason: "protected_minor" });
        await repo.logAttempt(tx, { accountId: a.id, claimId, profileId: profile.id, method: "tier3a_anchor_link", result: "blocked_minor" });
        return { claimId, outcome: "unverified" as const, reindex: [] as string[] };
      }
      if (relationship === "owner" && (await repo.otherVerifiedOwner(tx, profile.id, a.id))) {
        await repo.moveClaim(tx, claimId, "disputed_claim", { reason: "another_verified_owner" });
        await repo.securityEvent(tx, { kind: "claim_conflict", profileId: profile.id, claimId });
        return { claimId, outcome: "disputed" as const, reindex: [] as string[] };
      }
      // Parody / look-alike: a different, listed handle that reads the same goes to staff, never an automatic path. Checked
      // for managers too, so the reason is always recorded (security review, 26 Dec).
      const similar = await lookalikeOf(tx, profile);
      if (similar) {
        await repo.moveClaim(tx, claimId, "pending_review", { reason: "lookalike_handle" });
        await repo.logAttempt(tx, { accountId: a.id, claimId, profileId: profile.id, method: "tier3a_anchor_link", result: "lookalike_handle", detail: `Reads like @${similar}` });
      }
      if (relationship === "authorized_manager") {
        if (!similar) await repo.moveClaim(tx, claimId, "pending_review", { reason: "manager_request" });
        await repo.securityEvent(tx, { kind: "manager_request", profileId: profile.id, claimId });
      }
      if (similar || relationship === "authorized_manager") return { claimId, outcome: "unverified" as const, reindex: [] as string[] };
      if (c.state === "linked_pending") return { claimId, outcome: "linked_pending" as const, reindex: [] as string[] };
      return { claimId, outcome: "unverified" as const, reindex: [] as string[] };
    });
    if ("refused" in result) {
      throw new AppError("CONFLICT", "This account can't be added online. If it is yours and you asked MUSHIN to remove it, verify another of your accounts first, then confirm that you want it listed again; otherwise contact MUSHIN support.", { reason: "do_not_re_add" });
    }
    await after(result.reindex);
    return result;
  }

  async function claimView(id: Identity, claimId: string): Promise<CreatorClaim> {
    return d.db.withSystem(async (tx) => {
      const a = await core.requireAccount(tx, id.userId);
      const c = await repo.claimOf(tx, a.id, claimId);
      if (!c) throw new AppError("NOT_FOUND", "Claim not found");
      return core.view(c, (await repo.verifiedAnchor(tx, a.id)) !== null);
    });
  }

  /** A claim link for an outreach email (CREATOR_CLAIM_LINKS): the creator's largest account, its earlier links superseded. */
  async function issueClaimLink(tx: SystemTx, creatorId: string, recipientHash: string): Promise<string | null> {
    const [p] = await tx.execute<{ id: string; protected: boolean; claimed: boolean }>(sql`
      select p.id, (c.is_minor and c.minor_override_by_staff_id is null) protected, creator.creator_is_claimed(c.id) claimed
      from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id
      where p.creator_id = ${creatorId} and not p.pending_creator_verification order by p.followers desc nulls last limit 1`);
    if (!p || p.protected || p.claimed) return null;
    await tx.execute(sql`update creator.claim_tokens set revoked_at = now(), revoke_reason = 'superseded' where profile_id = ${p.id} and used_at is null and revoked_at is null`);
    const t = newClaimToken();
    await tx.execute(sql`insert into creator.claim_tokens (token_hash, profile_id, email_hash) values (${t.hash}, ${p.id}, ${recipientHash})`);
    return `${d.appUrl.replace(/\/$/, "")}/creator/claim?t=${t.token}`;
  }

  return { studio, previewLink, startFromToken, startFromUrl, claimView, issueClaimLink, after };
}

async function mustClaim(tx: SystemTx, accountId: string, claimId: string): Promise<repo.ClaimRow> {
  const c = await repo.claimOf(tx, accountId, claimId);
  if (!c) throw new Error("claim not found after insert");
  return c;
}

function safeMask(encrypted: string, key: Buffer): string | null {
  try {
    return maskEmail(decryptSecret(encrypted, key));
  } catch {
    return null;
  }
}
