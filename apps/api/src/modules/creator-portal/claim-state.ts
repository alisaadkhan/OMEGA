import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Creator claims (spec Part B; foundation CP-4, routes Stage 2). Pure rules used by the /creator routes and the staff
 * queues; the database (migrations 0156, 0158) enforces the same transition table and proof rules again, so a bug here
 * cannot verify anyone. See docs/architecture/creator-identity-verification.md.
 */
export const CLAIM_STATES = [
  "unverified", "pending_review", "verified_anchor", "linked_pending", "auto_verified_via_anchor", "disputed_claim", "rejected", "suspended",
] as const;
export type ClaimState = (typeof CLAIM_STATES)[number];

export const VERIFICATION_METHODS = ["tier1_email", "tier2_oauth", "tier3a_anchor_link", "tier3b_dm", "tier3c_bio_code", "tier3d_screenshot"] as const;
export type VerificationMethod = (typeof VERIFICATION_METHODS)[number];

/** Mirrors creator.claim_transition_allowed (0156); the integration test compares all 64 pairs. */
export const CLAIM_TRANSITIONS: Readonly<Record<ClaimState, readonly ClaimState[]>> = {
  unverified: ["pending_review", "verified_anchor", "disputed_claim", "rejected"],
  pending_review: ["unverified", "verified_anchor", "disputed_claim", "rejected"],
  linked_pending: ["pending_review", "verified_anchor", "auto_verified_via_anchor", "disputed_claim", "rejected"],
  verified_anchor: ["disputed_claim", "suspended"],
  auto_verified_via_anchor: ["verified_anchor", "disputed_claim", "rejected", "suspended"],
  disputed_claim: ["verified_anchor", "rejected", "suspended"],
  rejected: ["pending_review"],
  suspended: ["verified_anchor", "rejected"],
};

export function canTransition(from: ClaimState, to: ClaimState): boolean {
  return CLAIM_TRANSITIONS[from].includes(to);
}

export const isVerified = (s: ClaimState) => s === "verified_anchor" || s === "auto_verified_via_anchor";

/**
 * What a person who is not (yet) a verified owner may see (spec B.1.2): only already-public fields. Private data
 * (business email, negotiated rates, brand messages, notes, balances) is for verified owners only, and never while the
 * claim is disputed.
 */
export const canSeePrivateData = (s: ClaimState) => isVerified(s);

/** "brand@gmail.com" → "b***@g***.com" (spec B.1.2). */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${email[0]}***@${host[0] ?? ""}***${tld}`;
}

export const sha256Hex = (value: string) => createHash("sha256").update(value.trim().toLowerCase()).digest("hex");

/** A claim link token: 32 random bytes for the email link, only its SHA-256 stored (creator.claim_tokens). */
export function newClaimToken(): { token: string; hash: Buffer } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashClaimToken(token) };
}
export const hashClaimToken = (token: string) => createHash("sha256").update(token, "utf8").digest();

/**
 * The forwarded-outreach trap (spec B.1.4): a claim link proves access to the inbox it reached, not identity. Instant
 * Tier 1 only when the signed-in, provider-verified email is exactly the address the outreach went to; anything else
 * is downgraded to another proof (or a manager request) and the original address is told someone tried.
 */
export type Tier1Decision = { kind: "instant_tier1" } | { kind: "downgrade"; notifyOriginalAddress: boolean; reason: "email_unverified" | "email_mismatch" };

export function tier1Decision(o: { loginEmail: string; loginEmailVerified: boolean; outreachEmailHash: string }): Tier1Decision {
  if (!o.loginEmailVerified) return { kind: "downgrade", notifyOriginalAddress: false, reason: "email_unverified" };
  const a = Buffer.from(sha256Hex(o.loginEmail), "hex");
  const b = Buffer.from(o.outreachEmailHash, "hex");
  if (a.length === b.length && timingSafeEqual(a, b)) return { kind: "instant_tier1" };
  return { kind: "downgrade", notifyOriginalAddress: true, reason: "email_mismatch" };
}

/**
 * Fields only MUSHIN measures or staff decide (spec "locked fields"): a creator can never set them, even after
 * verification. Mirrors the field list allowed in creator.profile_drafts (0156), which has none of these.
 */
export const LOCKED_FIELDS = [
  "followers", "following", "posts", "engagement_rate", "avg_views", "median_views", "verified", "authenticity_score",
  "fake_follower_pct", "account_type", "is_minor", "niche_main", "country_source", "response_time", "on_time_delivery",
  "completion_rate", "completed_deals", "reviews",
] as const;
export const DRAFT_FIELDS = ["bio", "languages", "city", "country", "niches", "rates", "demographics", "portfolio", "availability", "brand_safety"] as const;
export type DraftField = (typeof DRAFT_FIELDS)[number];

export function editableField(field: string): field is DraftField {
  return (DRAFT_FIELDS as readonly string[]).includes(field);
}
