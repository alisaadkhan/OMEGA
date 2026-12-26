import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { AppError } from "@mushin/core";
import { PROOF_MAX_BYTES } from "@mushin/contracts";
import type { SystemTx } from "@mushin/db";
import { isVerified } from "./claim-state";
import { PROOF_BUCKET, type ClaimCore, type ClaimDeps, type Identity } from "./claims";
import * as repo from "./repository";
import { bioHasCode, hashCode, newCode, oauthState, readOAuthState, readScreenshot, scanAnchor, type Screenshot } from "./verification";

/**
 * The verification methods a creator starts (Stage 2): link check from the verified anchor (3A), DM and bio codes
 * (3B/3C), screenshots (3D) and platform sign-in (2). Every check is rate-limited per person ("verify" bucket) and
 * logged in creator.verification_attempts; staff decide whatever cannot be proven automatically.
 */
export function createMethods(d: ClaimDeps, core: ClaimCore) {
  async function limit(userId: string): Promise<void> {
    const r = await d.limiter.limit("verify", `user:${userId}`);
    if (!r.allowed) throw new AppError("RATE_LIMITED", "Too many verification tries. Please wait and try again.", { retryAfterSeconds: r.retryAfterSeconds });
  }

  async function openClaim(tx: SystemTx, id: Identity, claimId: string): Promise<repo.ClaimRow> {
    const a = await core.requireAccount(tx, id.userId);
    const c = await repo.claimOf(tx, a.id, claimId);
    if (!c) throw new AppError("NOT_FOUND", "Claim not found");
    if (isVerified(c.state)) throw new AppError("CONFLICT", "This account is already verified.");
    if (c.state === "disputed_claim" || c.state === "suspended") throw new AppError("CONFLICT", "MUSHIN staff are reviewing this claim.");
    if (c.state === "rejected") throw new AppError("CONFLICT", "This claim was rejected. Contact MUSHIN support.");
    return c;
  }

  /** Waiting for a person: the claim shows as pending review (never verified). */
  async function toReview(tx: SystemTx, c: repo.ClaimRow, reason: string): Promise<void> {
    if (c.state !== "pending_review") await repo.moveClaim(tx, c.id, "pending_review", { reason });
  }

  async function scan(id: Identity, claimId: string) {
    await limit(id.userId);
    const r = await d.db.withSystem(async (tx) => {
      const c = await openClaim(tx, id, claimId);
      const anchor = await repo.verifiedAnchor(tx, c.account_id);
      if (!anchor || anchor.id === c.id) throw new AppError("CONFLICT", "Verify one account first; then link this one from its bio.");
      if (c.state_reason === "lookalike_handle" || c.protected_minor) throw new AppError("CONFLICT", "MUSHIN staff review this account.");
      if (c.relationship !== "owner") throw new AppError("CONFLICT", "MUSHIN staff check accounts you manage for a creator.");
      // A link never verifies an account by itself (security reviews, 26 Dec). A link from the claimant's verified bio proves
      // nothing (they control it), and a link back from the claimed account's bio may be a mention of someone else's account
      // ("photos by @…") that was there before the claim. Both go to staff with the evidence; a bio code verifies at once.
      const back = await scanAnchor({ anchorUrl: c.canonical_url, anchorBio: c.bio, anchorLinks: [], target: anchor.canonical_url, bioFetch: d.bioFetch });
      if (back.result === "passed") {
        await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method: "tier3a_anchor_link", result: "pending_review", sourceUrl: back.evidenceUrl, detail: "this account links back to the verified account" });
        // Replaces a one-way reason (look-alike, minor and manager claims were refused above, so no staff flag is lost).
        await repo.moveClaim(tx, c.id, "pending_review", { reason: "anchor_link_match" });
        return { result: "pending_review", reindex: [] as string[], message: "This account links to your verified account. MUSHIN staff will confirm it; to verify it now, use a bio code instead." };
      }
      const links = await tx.execute<{ url: string }>(sql`select url from gcp.creator_links where creator_id = ${anchor.creator_id} and source in ('bio', 'profile_link') limit 50`);
      const forward = await scanAnchor({ anchorUrl: anchor.canonical_url, anchorBio: anchor.bio, anchorLinks: links.map((l) => l.url), target: c.canonical_url, bioFetch: d.bioFetch });
      if (forward.result === "passed") {
        await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method: "tier3a_anchor_link", result: "pending_review", sourceUrl: forward.evidenceUrl, detail: "one-way: the verified account links here, this account does not link back" });
        await toReview(tx, c, "anchor_link_one_way");
        return { result: "pending_review", reindex: [] as string[], message: "Your verified account links to this one, but this account does not link back yet. MUSHIN staff will check it; or add a link to your verified account in this account's bio and check again." };
      }
      const hub = back.result === "shared_link_hub" ? back : forward.result === "shared_link_hub" ? forward : null;
      if (hub) {
        await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method: "tier3a_anchor_link", result: "shared_link_hub", sourceUrl: hub.evidenceUrl, evidence: { profiles: hub.profiles } });
        await toReview(tx, c, "shared_link_hub");
        return { result: "pending_review", reindex: [] as string[], message: "That link page lists many creators, so MUSHIN staff will check it." };
      }
      // A link-in-bio page that could not be read here (CREATOR_BIO_FETCH off): a person checks it.
      const unread = back.result === "unavailable" || forward.result === "unavailable";
      const detail = unread ? "The link-in-bio page will be checked by MUSHIN staff." : "This account's bio does not link to your verified account yet. Add the link and check again, or use another method.";
      await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method: "tier3a_anchor_link", result: unread ? "pending_review" : "failed", detail });
      if (unread) await toReview(tx, c, "anchor_link_check");
      return { result: unread ? "pending_review" : "failed", reindex: [] as string[], message: detail };
    });
    await d.reindex(r.reindex);
    return { claimId, result: r.result, message: r.message };
  }

  /** A one-time code for a DM to MUSHIN's account (3B) or for the bio (3C). The code is shown once; only its hash is kept. */
  async function code(id: Identity, claimId: string, method: "tier3b_dm" | "tier3c_bio_code") {
    await limit(id.userId);
    return d.db.withSystem(async (tx) => {
      const c = await openClaim(tx, id, claimId);
      const fresh = newCode();
      await tx.execute(sql`update creator.verification_codes set expires_at = now() where claim_id = ${c.id} and method = ${method} and used_at is null and expires_at > now()`);
      const [row] = await tx.execute<{ expires_at: string }>(sql`insert into creator.verification_codes (claim_id, method, code_hash) values (${c.id}, ${method}, ${fresh.hash}) returning expires_at`);
      await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method, result: "pending_review", detail: "code issued" });
      if (method === "tier3b_dm") await toReview(tx, c, "dm_code_sent");
      return {
        code: fresh.code,
        expiresAt: new Date(row?.expires_at ?? Date.now() + 48 * 3_600_000).toISOString(),
        instructions: method === "tier3b_dm"
          ? `Send ${fresh.code} as a direct message from @${c.handle} to MUSHIN's official ${label(c.platform)} account. MUSHIN staff confirm it within 2 working days.`
          : `Add ${fresh.code} anywhere in your ${label(c.platform)} bio, then press "Check my bio". You can remove it once you are verified.`,
      };
    });
  }

  /** Checks the bio for the code: automatically with CREATOR_BIO_FETCH on, otherwise a person checks it. */
  async function checkBio(id: Identity, claimId: string) {
    await limit(id.userId);
    const r = await d.db.withSystem(async (tx) => {
      const c = await openClaim(tx, id, claimId);
      const [open] = await tx.execute<{ id: string; code_hash: Buffer }>(sql`
        select id, code_hash from creator.verification_codes where claim_id = ${c.id} and method = 'tier3c_bio_code' and used_at is null and expires_at > now() order by created_at desc limit 1`);
      if (!open) throw new AppError("CONFLICT", "Get a new bio code first.");
      const auto = c.relationship === "owner" && !c.protected_minor && c.state_reason !== "lookalike_handle";
      if (!d.bioFetch || !auto) {
        await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method: "tier3c_bio_code", result: "pending_review", sourceUrl: c.canonical_url });
        await toReview(tx, c, "bio_code_check");
        return { result: "pending_review", reindex: [] as string[], message: "MUSHIN staff will check your bio for the code." };
      }
      const found = await bioHasCode(c.canonical_url, Buffer.from(open.code_hash));
      if (found === "needs_review") {
        await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method: "tier3c_bio_code", result: "pending_review", sourceUrl: c.canonical_url, detail: "code on the page but not in the profile's own description" });
        await toReview(tx, c, "bio_code_check");
        return { result: "pending_review", reindex: [] as string[], message: "MUSHIN staff will check your bio for the code." };
      }
      if (found !== "found") {
        await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method: "tier3c_bio_code", result: found === "unreadable" ? "unavailable" : "failed", sourceUrl: c.canonical_url });
        return { result: "failed", reindex: [] as string[], message: found === "unreadable" ? "Your profile page could not be read right now. Try again later." : "The code is not in your bio yet." };
      }
      await tx.execute(sql`update creator.verification_codes set used_at = now() where id = ${open.id}`);
      const v = await core.verify(tx, c, "tier3c_bio_code", { evidenceUrl: c.canonical_url });
      return { result: v.outcome, reindex: v.reindex, message: messageFor(v.outcome) };
    });
    await d.reindex(r.reindex);
    return { claimId, result: r.result, message: r.message };
  }

  async function storeProof(prefix: string, shot: Screenshot): Promise<string> {
    if (!d.storage) throw new AppError("PROVIDER_UNAVAILABLE", "Screenshot upload is not available on this server. Use another method.");
    const key = `${prefix}/${randomUUID()}.${shot.ext}`;
    await d.storage.ensureBucket(PROOF_BUCKET, { public: false, fileSizeLimit: PROOF_MAX_BYTES, allowedMimeTypes: ["image/png", "image/jpeg", "image/webp"] });
    await d.storage.put(PROOF_BUCKET, key, shot.bytes, shot.contentType);
    return key;
  }

  /** 3D: a screenshot of the account's own settings or analytics page, for staff to compare. */
  async function screenshot(id: Identity, claimId: string, dataUrl: string) {
    await limit(id.userId);
    const shot = readScreenshot(dataUrl, PROOF_MAX_BYTES);
    if ("error" in shot) throw new AppError("VALIDATION_FAILED", shot.error, { field: "image" });
    const check = await d.db.withSystem(async (tx) => openClaim(tx, id, claimId));
    const key = await storeProof(`claims/${check.id}`, shot);
    await d.db.withSystem(async (tx) => {
      const c = await openClaim(tx, id, claimId);
      await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method: "tier3d_screenshot", result: "pending_review", storageKey: key, contentType: shot.contentType });
      await toReview(tx, c, "screenshot_review");
    });
    return { claimId, result: "pending_review", message: "Thanks. MUSHIN staff will compare the screenshot with the account." };
  }

  /** Demographics proof screenshot (staff confirm the numbers). Returns the storage key. */
  async function demographicsProof(accountId: string, dataUrl: string): Promise<{ key: string; contentType: string }> {
    const shot = readScreenshot(dataUrl, PROOF_MAX_BYTES);
    if ("error" in shot) throw new AppError("VALIDATION_FAILED", shot.error, { field: "image" });
    return { key: await storeProof(`demographics/${accountId}`, shot), contentType: shot.contentType };
  }

  const redirectUri = () => `${d.appUrl.replace(/\/$/, "")}/creator/oauth/callback`;

  async function oauthStart(id: Identity, claimId: string): Promise<{ url: string }> {
    await limit(id.userId);
    return d.db.withSystem(async (tx) => {
      const c = await openClaim(tx, id, claimId);
      const adapter = d.oauth[c.platform];
      const no = adapter?.unavailable() ?? "Sign-in for this platform is not available yet.";
      if (!adapter || adapter.unavailable()) {
        await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method: "tier2_oauth", result: "unavailable", detail: no });
        throw new AppError("PROVIDER_UNAVAILABLE", no);
      }
      return { url: adapter.authorizeUrl(oauthState(d.encryptionKey, c.id, c.account_id), redirectUri()) };
    });
  }

  async function oauthComplete(id: Identity, code: string, state: string) {
    await limit(id.userId);
    const s = readOAuthState(d.encryptionKey, state);
    if (!s) throw new AppError("VALIDATION_FAILED", "This sign-in link has expired. Start again.");
    const c0 = await d.db.withSystem(async (tx) => openClaim(tx, id, s.claimId));
    if (c0.account_id !== s.accountId) throw new AppError("FORBIDDEN", "This sign-in belongs to another account.");
    const adapter = d.oauth[c0.platform];
    if (!adapter || adapter.unavailable()) throw new AppError("PROVIDER_UNAVAILABLE", "Sign-in for this platform is not available.");
    let who;
    try { who = await adapter.complete(code, redirectUri()); } catch (err) {
      await d.db.withSystem((tx) => repo.logAttempt(tx, { accountId: c0.account_id, claimId: c0.id, profileId: c0.profile_id, method: "tier2_oauth", result: "failed", detail: err instanceof Error ? err.message : "sign-in failed" }));
      throw new AppError("PROVIDER_UNAVAILABLE", "The sign-in could not be completed. Try again or use another method.");
    }
    const r = await d.db.withSystem(async (tx) => {
      const c = await openClaim(tx, id, s.claimId);
      const [p] = await tx.execute<{ canonical_platform_id: string | null }>(sql`select canonical_platform_id from gcp.creator_profiles where id = ${c.profile_id}`);
      const matches = p?.canonical_platform_id ? p.canonical_platform_id === who.platformAccountId : who.urls.includes(c.canonical_url);
      if (!matches || c.relationship !== "owner" || c.protected_minor || c.state_reason === "lookalike_handle") {
        await repo.logAttempt(tx, { accountId: c.account_id, claimId: c.id, profileId: c.profile_id, method: "tier2_oauth", result: matches ? "pending_review" : "failed", evidence: { platformAccountId: who.platformAccountId } });
        if (matches) await toReview(tx, c, "oauth_review");
        return { result: matches ? "pending_review" : "failed", reindex: [] as string[], message: matches ? "MUSHIN staff review this account." : "You signed in to a different account than the one you are claiming." };
      }
      if (!p?.canonical_platform_id) await tx.execute(sql`update gcp.creator_profiles set canonical_platform_id = ${who.platformAccountId} where id = ${c.profile_id} and canonical_platform_id is null`);
      const v = await core.verify(tx, c, "tier2_oauth", { platformAccountId: who.platformAccountId, subjectHash: who.subjectHash });
      return { result: v.outcome, reindex: v.reindex, message: messageFor(v.outcome) };
    });
    await d.reindex(r.reindex);
    return { claimId: s.claimId, result: r.result, message: r.message };
  }

  /** Staff typed the code received in a DM: compared with the stored hash, used once. */
  async function useDmCode(tx: SystemTx, claimId: string, typed: string): Promise<boolean> {
    const [row] = await tx.execute<{ id: string }>(sql`
      update creator.verification_codes set used_at = now()
      where id = (select id from creator.verification_codes where claim_id = ${claimId} and method = 'tier3b_dm' and used_at is null and expires_at > now()
        and code_hash = ${hashCode(typed)} limit 1)
      returning id`);
    return Boolean(row);
  }

  return { scan, code, checkBio, screenshot, demographicsProof, oauthStart, oauthComplete, useDmCode };
}

const label = (p: string) => ({ instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", facebook: "Facebook" })[p] ?? p;
const messageFor = (o: string) =>
  o === "verified" ? "Verified. Your profile is now yours to manage." : o === "disputed" ? "Another person has already verified this account. MUSHIN staff will review both claims." : "MUSHIN staff will review this account.";
