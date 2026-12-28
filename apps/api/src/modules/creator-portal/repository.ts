import { sql } from "drizzle-orm";
import type { SystemTx } from "@mushin/db";
import { profileMatchKey, urlHash } from "../creators/index";
import type { ClaimState, VerificationMethod } from "./claim-state";

/**
 * Creator portal storage (0156 + 0158). Every function runs as the API's system role after the caller has checked who
 * is asking; the database repeats the claim rules (transitions, proof receipts, one verified owner, protected minors).
 */
export type AccountRow = {
  id: string; user_id: string; status: "active" | "suspended"; availability: "available" | "busy" | "paused";
  agreement_version: string | null; notify_claim_attempts: boolean; notify_messages: boolean; deletion_requested_at: string | null;
};

export async function accountOf(tx: SystemTx, userId: string): Promise<AccountRow | null> {
  const [a] = await tx.execute<AccountRow>(sql`
    select id, user_id, status, availability, agreement_version, notify_claim_attempts, notify_messages, deletion_requested_at
    from creator.accounts where user_id = ${userId}`);
  return a ?? null;
}

/** Accepting the agreement creates the creator account; accepting a newer version records it. */
export async function acceptAgreement(tx: SystemTx, userId: string, version: string): Promise<void> {
  await tx.execute(sql`
    insert into creator.accounts (user_id, agreement_version, agreement_accepted_at) values (${userId}, ${version}, now())
    on conflict (user_id) do update set agreement_version = excluded.agreement_version, agreement_accepted_at = now()
    where creator.accounts.agreement_version is distinct from excluded.agreement_version`);
}

export async function updateAccount(tx: SystemTx, id: string, p: { availability?: string; notifyClaimAttempts?: boolean; notifyMessages?: boolean; deletionRequested?: boolean }): Promise<void> {
  await tx.execute(sql`
    update creator.accounts set
      availability = coalesce(${p.availability ?? null}, availability),
      notify_claim_attempts = coalesce(${p.notifyClaimAttempts ?? null}, notify_claim_attempts),
      notify_messages = coalesce(${p.notifyMessages ?? null}, notify_messages),
      deletion_requested_at = case when ${p.deletionRequested ?? false} then coalesce(deletion_requested_at, now()) else deletion_requested_at end
    where id = ${id}`);
}

export type ClaimRow = {
  id: string; account_id: string; profile_id: string; relationship: "owner" | "authorized_manager"; state: ClaimState; method: VerificationMethod | null;
  anchor_claim_id: string | null; state_reason: string | null; created_at: string; updated_at: string;
  platform: "instagram" | "tiktok" | "youtube" | "facebook"; handle: string; canonical_url: string; followers: number | null; bio: string | null;
  added_via: string; creator_id: string; creator_status: string; display_name: string; avatar_url: string | null; protected_minor: boolean;
  open_code_method: "tier3b_dm" | "tier3c_bio_code" | null; open_code_expires: string | null;
};

const CLAIMS = sql`
  select k.id, k.account_id, k.profile_id, k.relationship, k.state, k.method, k.anchor_claim_id, k.state_reason, k.created_at, k.updated_at,
    p.platform, p.handle, p.canonical_url, p.followers, p.bio, p.added_via, c.id creator_id, c.status creator_status, c.display_name,
    coalesce(p.avatar_url, c.avatar_url) avatar_url, (c.is_minor and c.minor_override_by_staff_id is null) protected_minor,
    oc.method open_code_method, oc.expires_at open_code_expires
  from creator.claims k
  join gcp.creator_profiles p on p.id = k.profile_id
  join gcp.creators c on c.id = p.creator_id
  left join lateral (
    select v.method, v.expires_at from creator.verification_codes v
    where v.claim_id = k.id and v.used_at is null and v.expires_at > now() order by v.created_at desc limit 1
  ) oc on true`;

export async function claimsOf(tx: SystemTx, accountId: string): Promise<ClaimRow[]> {
  return [...(await tx.execute<ClaimRow>(sql`${CLAIMS} where k.account_id = ${accountId} order by (k.anchor_claim_id is null) desc, k.created_at`))];
}

export async function claimOf(tx: SystemTx, accountId: string, claimId: string): Promise<ClaimRow | null> {
  const [c] = await tx.execute<ClaimRow>(sql`${CLAIMS} where k.account_id = ${accountId} and k.id = ${claimId} for update of k`);
  return c ?? null;
}

export async function claimById(tx: SystemTx, claimId: string): Promise<ClaimRow | null> {
  const [c] = await tx.execute<ClaimRow>(sql`${CLAIMS} where k.id = ${claimId} for update of k`);
  return c ?? null;
}

/** The account's verified owner anchor: the first verified owner claim (the portal's home account). */
export async function verifiedAnchor(tx: SystemTx, accountId: string): Promise<ClaimRow | null> {
  const [c] = await tx.execute<ClaimRow>(sql`${CLAIMS}
    where k.account_id = ${accountId} and k.relationship = 'owner' and k.state = 'verified_anchor' order by k.updated_at limit 1`);
  return c ?? null;
}

export type ProfileRow = {
  id: string; creator_id: string; platform: string; handle: string; canonical_url: string; followers: number | null; bio: string | null;
  canonical_platform_id: string | null; added_via: string; creator_status: string; protected_minor: boolean;
};

export async function profileByUrl(tx: SystemTx, platform: string, canonicalUrl: string): Promise<ProfileRow | null> {
  const [p] = await tx.execute<ProfileRow>(sql`
    select p.id, p.creator_id, p.platform, p.handle, p.canonical_url, p.followers, p.bio, p.canonical_platform_id, p.added_via, c.status creator_status,
      (c.is_minor and c.minor_override_by_staff_id is null) protected_minor
    from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id
    where p.platform = ${platform} and (p.canonical_url = ${canonicalUrl}
      or (p.platform = 'facebook' and gcp.profile_match_key(p.canonical_url) = ${profileMatchKey(canonicalUrl)}))`);
  return p ?? null;
}

/** Version of the words a creator agrees to when listing a removed account again (ClaimFlow.tsx shows them). */
export const RELIST_CONSENT_VERSION = "relist-2026-12-28";

/**
 * The link's do-not-re-add entries (hashed by comparison key, so every Facebook spelling is one entry). A ban, or an
 * entry of unknown origin (a restored backup keeps only hashes), blocks every account; a removal the person asked for
 * can be lifted only by its verified owner's explicit consent (owner decision, 28 Dec).
 */
export async function suppressionOf(tx: SystemTx, canonicalUrl: string): Promise<{ ban: boolean; removal: boolean; urlHash: string }> {
  const h = urlHash(canonicalUrl);
  const rows = await tx.execute<{ removal: boolean }>(sql`
    select (removal_request_id is not null and banned_creator_id is null) removal from gcp.creator_suppressions where url_hash = ${h}`);
  return { ban: rows.some((r) => !r.removal), removal: rows.some((r) => r.removal), urlHash: h };
}

/** The creator asked, in so many words, to list a removed account again (append-only record, creator.relist_consents). */
export async function recordRelistConsent(tx: SystemTx, c: { accountId: string; profileId: string; urlHash: string }): Promise<void> {
  await tx.execute(sql`
    insert into creator.relist_consents (account_id, profile_id, url_hash, consent_version)
    values (${c.accountId}, ${c.profileId}, ${c.urlHash}, ${RELIST_CONSENT_VERSION}) on conflict (account_id, profile_id) do nothing`);
}

/**
 * Every listed handle on one platform (active creators: catalogue entries and creator-added accounts once verified),
 * most followed first, for the look-alike comparison in code. No narrowing in SQL: the comparison folds homoglyphs, leet
 * digits, decoration words and repeated letters, so a SQL prefix on the raw letters missed real look-alikes (security
 * review, 26 Dec). shortcut: one query and a code-side comparison per automatic claim step; fine for the Pakistan-only
 * catalogue (thousands of profiles a platform); past ~50k a platform, store handleSkeleton in an indexed column instead.
 */
export async function listedHandles(tx: SystemTx, platform: string, exceptProfile: string): Promise<string[]> {
  const rows = await tx.execute<{ handle: string }>(sql`
    select p.handle from gcp.creator_profiles p join gcp.creators c on c.id = p.creator_id
    where p.platform = ${platform} and p.id <> ${exceptProfile} and c.status = 'active'
      and (p.added_via <> 'creator' or not p.pending_creator_verification)
    order by p.followers desc nulls last`);
  return rows.map((r) => r.handle);
}

/** Another account's verified owner claim on this social account, if any. */
export async function otherVerifiedOwner(tx: SystemTx, profileId: string, accountId: string): Promise<string | null> {
  const [r] = await tx.execute<{ id: string }>(sql`
    select id from creator.claims where profile_id = ${profileId} and account_id <> ${accountId} and relationship = 'owner'
      and state in ('verified_anchor', 'auto_verified_via_anchor')`);
  return r?.id ?? null;
}

export async function existingClaim(tx: SystemTx, accountId: string, profileId: string): Promise<string | null> {
  const [r] = await tx.execute<{ id: string }>(sql`select id from creator.claims where account_id = ${accountId} and profile_id = ${profileId}`);
  return r?.id ?? null;
}

export async function insertClaim(tx: SystemTx, c: { accountId: string; profileId: string; relationship: string; linked: boolean; reason?: string | null }): Promise<string> {
  const [r] = await tx.execute<{ id: string }>(sql`
    insert into creator.claims (account_id, profile_id, relationship, state, state_reason)
    values (${c.accountId}, ${c.profileId}, ${c.relationship}, ${c.linked ? "linked_pending" : "unverified"}, ${c.reason ?? null})
    on conflict (account_id, profile_id) do nothing returning id`);
  if (r) return r.id;
  const id = await existingClaim(tx, c.accountId, c.profileId);
  if (!id) throw new Error("claim insert returned no row");
  return id;
}

export async function moveClaim(tx: SystemTx, claimId: string, to: ClaimState, o: { method?: VerificationMethod | null; reason?: string | null; anchorClaimId?: string | null } = {}): Promise<void> {
  await tx.execute(sql`
    update creator.claims set state = ${to}, method = coalesce(${o.method ?? null}, method), state_reason = ${o.reason ?? null},
      anchor_claim_id = coalesce(${o.anchorClaimId ?? null}::uuid, anchor_claim_id), updated_at = now()
    where id = ${claimId}`);
}

export async function addProof(tx: SystemTx, p: { claimId: string; method: VerificationMethod; platformAccountId?: string | null; subjectHash?: string | null; evidenceUrl?: string | null; reviewedBy?: string | null }): Promise<void> {
  await tx.execute(sql`
    insert into creator.verification_proofs (claim_id, method, platform_account_id, provider_subject_hash, evidence_url, reviewed_by_staff_id)
    values (${p.claimId}, ${p.method}, ${p.platformAccountId ?? null}, ${p.subjectHash ?? null}, ${p.evidenceUrl ?? null}, ${p.reviewedBy ?? null})`);
}

export type AttemptInput = {
  accountId: string | null; claimId: string | null; profileId: string | null; method: VerificationMethod | "staff_decision"; result: string;
  detail?: string | null; sourceUrl?: string | null; storageKey?: string | null; contentType?: string | null; evidence?: Record<string, unknown> | null; reviewedBy?: string | null;
};

export async function logAttempt(tx: SystemTx, a: AttemptInput): Promise<string> {
  const [r] = await tx.execute<{ id: string }>(sql`
    insert into creator.verification_attempts (account_id, claim_id, profile_id, method, result, detail, source_url, storage_key, content_type, evidence, reviewed_by_staff_id)
    values (${a.accountId}, ${a.claimId}, ${a.profileId}, ${a.method}, ${a.result}, ${a.detail ? a.detail.slice(0, 500) : null}, ${a.sourceUrl ?? null},
      ${a.storageKey ?? null}, ${a.contentType ?? null}, ${a.evidence ? JSON.stringify(a.evidence) : null}::jsonb, ${a.reviewedBy ?? null})
    returning id`);
  if (!r) throw new Error("attempt insert returned no row");
  return r.id;
}

/** A security notice, recorded only (no email is sent: delivery is 'logged_only' by database rule). */
export async function securityEvent(tx: SystemTx, e: { kind: string; profileId?: string | null; claimId?: string | null; recipientHash?: string | null; detail?: Record<string, unknown> }): Promise<void> {
  await tx.execute(sql`
    insert into creator.security_events (kind, profile_id, claim_id, recipient_hash, detail)
    values (${e.kind}, ${e.profileId ?? null}, ${e.claimId ?? null}, ${e.recipientHash ?? null}, ${e.detail ? JSON.stringify(e.detail) : null}::jsonb)`);
}

/**
 * A social account MUSHIN does not list yet, added by the creator: its own hidden catalogue entry (no brand sees a
 * hidden creator) with an unmeasured profile marked as waiting for the creator's verification. Nothing is collected.
 */
export async function addCreatorProfile(tx: SystemTx, p: { platform: string; canonicalUrl: string; handle: string; platformAccountId: string | null }): Promise<string> {
  const [c] = await tx.execute<{ id: string }>(sql`
    insert into gcp.creators (display_name, primary_handle, primary_platform, status, hidden_at, hidden_reason, assessment_status)
    values (${p.handle.slice(0, 200)}, ${p.handle.slice(0, 100)}, ${p.platform}, 'hidden', now(), 'Added by the creator: waiting for their account to be verified', 'pending')
    returning id`);
  if (!c) throw new Error("creator insert returned no row");
  const [r] = await tx.execute<{ id: string }>(sql`
    insert into gcp.creator_profiles (creator_id, platform, handle, canonical_url, added_via, pending_creator_verification, canonical_platform_id)
    values (${c.id}, ${p.platform}, ${p.handle.slice(0, 100)}, ${p.canonicalUrl}, 'creator', true, ${p.platformAccountId})
    returning id`);
  if (!r) throw new Error("profile insert returned no row");
  return r.id;
}

/**
 * A verified creator-added account joins the catalogue: under the anchor's creator when the creator has one (the
 * placeholder entry is marked merged into it, as identity merges do), otherwise as its own creator, still unmeasured.
 * Returns the creators whose search entry must be rebuilt.
 */
export async function settleVerifiedProfile(tx: SystemTx, profileId: string, anchorCreatorId: string | null, accountId: string): Promise<string[]> {
  const [p] = await tx.execute<{ creator_id: string; added_via: string; pending: boolean; canonical_url: string }>(sql`
    select creator_id, added_via, pending_creator_verification pending, canonical_url from gcp.creator_profiles where id = ${profileId} for update`);
  if (!p || !p.pending) return p ? [p.creator_id] : [];
  // On the do-not-re-add list, the account stays hidden: always for a ban; for a removal the person asked for, until
  // the database lifts it for this verified owner who consented (creator.relist_lift checks both again).
  const listed = await suppressionOf(tx, p.canonical_url);
  if (listed.ban) return [];
  if (listed.removal) {
    const [r] = await tx.execute<{ n: number }>(sql`select creator.relist_lift(${profileId}::uuid, ${accountId}::uuid) n`);
    if ((r?.n ?? 0) <= 0) return [];
    await securityEvent(tx, { kind: "relist_completed", profileId, detail: { entriesLifted: r?.n ?? 0, consentVersion: RELIST_CONSENT_VERSION } });
  }
  if (anchorCreatorId && anchorCreatorId !== p.creator_id) {
    await tx.execute(sql`update gcp.creator_profiles set creator_id = ${anchorCreatorId}, merged_from_creator_id = ${p.creator_id}, pending_creator_verification = false where id = ${profileId}`);
    await tx.execute(sql`update gcp.creators set status = 'merged', merged_into_id = ${anchorCreatorId} where id = ${p.creator_id} and status = 'hidden'`);
    return [anchorCreatorId, p.creator_id];
  }
  await tx.execute(sql`update gcp.creator_profiles set pending_creator_verification = false where id = ${profileId}`);
  await tx.execute(sql`update gcp.creators set status = 'active', hidden_at = null, hidden_reason = null where id = ${p.creator_id} and status = 'hidden' and hidden_by_staff_id is null`);
  return [p.creator_id];
}

/**
 * The reverse of settleVerifiedProfile for an account marked as an impersonator (security review, 26 Dec): every
 * account it added and proved itself goes back to its own hidden entry, waiting for verification, unless another
 * active account holds a proven claim on it (owner or manager, frozen or not). Moves first, then hides every entry
 * left with no settled account, so the order of the rows never matters (third security review). Returns the creators
 * whose search entry must be rebuilt (the ones it left and the restored ones).
 */
export async function unsettleProfilesOf(tx: SystemTx, accountId: string): Promise<string[]> {
  const rows = await tx.execute<SettledRow>(sql`
    select p.id, p.creator_id, p.merged_from_creator_id from gcp.creator_profiles p
    where p.added_via = 'creator' and not p.pending_creator_verification
      and exists (select 1 from creator.claims k join creator.verification_proofs v on v.claim_id = k.id
        where k.profile_id = p.id and k.account_id = ${accountId})
      and not exists (select 1 from creator.claims k join creator.verification_proofs v on v.claim_id = k.id
        join creator.accounts a on a.id = k.account_id
        where k.profile_id = p.id and k.account_id <> ${accountId} and a.status = 'active' and k.state <> 'rejected')
    for update of p`);
  return moveBack(tx, [...rows], "Added by an account marked as an impersonator");
}

type SettledRow = { id: string; creator_id: string; merged_from_creator_id: string | null };

/** Each profile back to its own entry, waiting for verification; then every entry left with no settled account hides. */
async function moveBack(tx: SystemTx, rows: SettledRow[], reason: string): Promise<string[]> {
  if (rows.length === 0) return [];
  const touched = new Set<string>();
  for (const p of rows) {
    const home = p.merged_from_creator_id ?? p.creator_id;
    await tx.execute(sql`update gcp.creator_profiles set creator_id = ${home}, merged_from_creator_id = null, pending_creator_verification = true where id = ${p.id}`);
    touched.add(p.creator_id).add(home);
  }
  const ids = [...touched];
  await tx.execute(sql`update gcp.creators c set status = 'hidden', merged_into_id = null, hidden_at = now(), hidden_reason = ${reason}
    where c.id in ${ids} and c.status in ('merged', 'active', 'removal_requested')
      and not exists (select 1 from gcp.creator_profiles q where q.creator_id = c.id and not q.pending_creator_verification)`);
  return ids;
}

/**
 * A re-listed page stands only while the owner who consented holds a verified owner claim on it from an active account
 * (reviews, 28 Dec). Run after every staff decision that freezes, rejects or suspends, after a creator asks to delete
 * their account and after a MUSHIN account is deleted (creator.relist_stands holds the rule): creator.relist_restore puts back
 * each removal that no longer stands, whoever else vouches for the page, and its page goes back to its own hidden
 * entry, waiting for verification. Unfreezing that owner settles it again through settleVerifiedProfile, which lifts
 * the removal again on the consent already recorded. Returns the creators whose search entry must be rebuilt.
 */
export async function undoStaleRelists(tx: SystemTx, claimId: string | null): Promise<string[]> {
  const back = await tx.execute<{ profile_id: string | null }>(sql`select r.p profile_id from creator.relist_restore() as r(p)`);
  if (back.length === 0) return [];
  await securityEvent(tx, { kind: "relist_restored", claimId, detail: { entriesRestored: back.length } });
  const ids = back.flatMap((b) => (b.profile_id ? [b.profile_id] : []));
  if (ids.length === 0) return [];
  const rows = await tx.execute<SettledRow>(sql`select p.id, p.creator_id, p.merged_from_creator_id from gcp.creator_profiles p
    where p.id in ${ids} and not p.pending_creator_verification for update of p`);
  return moveBack(tx, [...rows], "Re-listed by an owner whose claim no longer stands");
}
