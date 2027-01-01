import { sql } from "drizzle-orm";

/**
 * Whether customers may see a creator row aliased `c` anywhere (search, lists, campaigns, exports, analytics): active,
 * and not a possible minor without a staff override. One definition, so a rule added here protects every path at once
 * (2026-11-15: five modules carried their own identical copy).
 */
export const CREATOR_BASE_VISIBLE = sql`c.status = 'active' and not (c.is_minor and c.minor_override_by_staff_id is null)`;
/**
 * What a customer may see: the base rule, and a creator another account's upload brought in stays that account's alone for
 * 90 days (owner, 6 Dec). Fails closed (security review): without an account (the public showcase, system reads for
 * customers) a reserved creator is not shown. Only the shared search projection uses the base rule.
 */
export const CREATOR_VISIBLE = sql`${CREATOR_BASE_VISIBLE}
  and (c.exclusive_until is null or c.exclusive_until <= now() or c.exclusive_workspace_id = platform.current_workspace_id())`;

/** Customer search gate. Separate from outreach/campaign eligibility, which has its own audience and activity rules. */
export type SearchEligibilityInput = {
  status: string;
  niche: string | null;
  country: string | null;
  countrySource: string | null;
  accountType: string | null;
  accountTypeConfidence: string | null;
  organisation: boolean;
  hasEmail: boolean;
  profiles: readonly { followers: number | null; country?: string | null; countryStatus?: string | null; diaspora?: boolean | null }[];
};

/**
 * Pakistan only, with the Pakistani diaspora kept (owner, 1 Jan; diaspora 4 Nov): the creator's own country is Pakistan,
 * or a profile's country decision is Pakistan, or a profile abroad states Pakistani identity (0081). A creator in another
 * country is not shown in customer search. Mirrored by platform.creator_is_search_eligible (0166).
 */
export function isPakistanLinked(value: Pick<SearchEligibilityInput, "country" | "countrySource" | "profiles">): boolean {
  return (value.country?.trim().toUpperCase() === "PK" && !!value.countrySource) ||
    value.profiles.some((profile) => profile.countryStatus === "pakistan" || (profile.countryStatus === "foreign" && profile.diaspora === true));
}

export function isSearchEligible(value: SearchEligibilityInput): boolean {
  return value.status === "active" && value.hasEmail &&
    !!value.niche?.trim() && value.niche.trim().toLowerCase() !== "unknown" &&
    isPakistanLinked(value) &&
    value.accountType === "INDIVIDUAL_CREATOR" && ["medium", "high"].includes(value.accountTypeConfidence ?? "") && !value.organisation &&
    value.profiles.some((profile) => profile.followers !== null && profile.followers > 0);
}

/** Database form of the same gate, applied again at the final read boundary. */
export const CREATOR_SEARCH_ELIGIBLE = sql`platform.creator_is_search_eligible(c.id)`;

/**
 * A creator with at least one email not shown to be invalid, from a card row's contact states (kind and status only, no
 * value). Customer search ranks these first (owner, 22 Nov). Having an email does not make outreach allowed: plan,
 * sender, suppression and sending rules are checked when an email is sent.
 */
export const hasUsableEmail = (states: readonly { kind: string; status: string }[]): boolean => states.some((k) => k.kind === "email" && k.status !== "invalid");
/** The same for a phone number. */
export const hasUsablePhone = (states: readonly { kind: string; status: string }[]): boolean => states.some((k) => k.kind === "phone" && k.status !== "invalid");
