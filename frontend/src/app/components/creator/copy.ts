import type { ClaimStateView, VerificationMethodView } from "@mushin/contracts";

/** Plain-English words for claim states, verification methods and missing profile parts. Only the lazy creator portal reads
 * these, so they stay out of the main bundle (views.ts is shared with the sign-in pages and the router). */
export type StateCopy = { label: string; tone: "ok" | "wait" | "bad" | "plain"; help: string };
export const CLAIM_STATE_COPY: Record<ClaimStateView, StateCopy> = {
  unverified: { label: "Not verified yet", tone: "plain", help: "Choose a way to prove this account is yours." },
  pending_review: { label: "Waiting for MUSHIN", tone: "wait", help: "A person at MUSHIN is checking your proof. The result shows here." },
  verified_anchor: { label: "Verified", tone: "ok", help: "This is your verified main account. Your published profile shows on it." },
  linked_pending: { label: "Linked, not verified", tone: "plain", help: "Prove it with a link from your verified account, or another method." },
  auto_verified_via_anchor: { label: "Verified", tone: "ok", help: "Verified through the link on your main account." },
  disputed_claim: { label: "Disputed", tone: "bad", help: "Someone else has also verified this account. MUSHIN will contact you." },
  rejected: { label: "Not accepted", tone: "bad", help: "MUSHIN could not confirm this account is yours." },
  suspended: { label: "Frozen", tone: "bad", help: "This claim is frozen while MUSHIN reviews it." },
};

export const METHOD_COPY: Record<VerificationMethodView, { title: string; how: string }> = {
  tier1_email: { title: "Email link", how: "Open the link MUSHIN emailed to the account's contact address while signed in with that address." },
  tier2_oauth: { title: "Sign in with the platform", how: "Sign in to the platform and allow MUSHIN to read your channel's name. Nothing is posted." },
  tier3a_anchor_link: { title: "Link back to your verified account", how: "Add a link to your verified main account in this account's bio, then check. MUSHIN staff confirm the link; a bio code verifies at once." },
  tier3b_dm: { title: "Message code", how: "Send the code from this account to MUSHIN's account on the platform. A person checks it." },
  tier3c_bio_code: { title: "Bio code", how: "Put the code in this account's bio for a moment, then check. You can remove it afterwards." },
  tier3d_screenshot: { title: "Screenshot", how: "Send a screenshot of this account's own settings page, showing the handle. A person checks it." },
};

export const REASON_COPY: Record<string, string> = {
  lookalike_handle: "The handle looks like another listed creator's, so a person checks it.",
  protected_minor: "This account belongs to a protected minor. Only MUSHIN staff can verify it.",
  another_verified_owner: "Another person already verified this account.",
  manager_request: "You asked to manage this account for the creator. MUSHIN confirms with the creator first.",
  shared_link_hub: "Your link page lists many creators, so a person checks it.",
  anchor_link_one_way: "Your verified account links here, but this account does not link back yet, so a person checks it.",
  anchor_link_match: "This account links to your verified account. A person confirms the link.",
  anchor_link_check: "Your link-in-bio page is checked by a person.",
};

/** Profile completeness items, in the words the overview shows. */
export const MISSING_COPY: Record<string, string> = {
  verification: "Verify one account", bio: "Write a short bio", languages: "Add your languages", niches: "Pick up to three niches",
  rates: "Add your rates", demographics: "Add your audience", portfolio: "Add past work",
};
