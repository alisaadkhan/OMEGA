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
  profiles: readonly { followers: number | null }[];
};

export function isSearchEligible(value: SearchEligibilityInput): boolean {
  return value.status === "active" && value.hasEmail &&
    !!value.niche?.trim() && value.niche.trim().toLowerCase() !== "unknown" &&
    !!value.country?.trim() && value.country.trim().toLowerCase() !== "unknown" && !!value.countrySource &&
    value.accountType === "INDIVIDUAL_CREATOR" && ["medium", "high"].includes(value.accountTypeConfidence ?? "") && !value.organisation &&
    value.profiles.some((profile) => profile.followers !== null && profile.followers > 0);
}

/** Database form of the same gate, applied again at the final read boundary. */
export const CREATOR_SEARCH_ELIGIBLE = sql`(
  c.status = 'active'
  and nullif(btrim(c.niche_main), '') is not null and lower(btrim(c.niche_main)) <> 'unknown'
  and nullif(btrim(c.country), '') is not null and lower(btrim(c.country)) <> 'unknown' and c.country_source is not null
  and c.account_type = 'INDIVIDUAL_CREATOR' and c.account_type_confidence in ('medium', 'high')
  and (c.organisation_category is null or c.organisation_override_by_staff_id is not null)
  and exists (select 1 from gcp.creator_profiles ep where ep.creator_id = c.id and ep.followers > 0)
  and exists (select 1 from gcp.creator_contacts ek where ek.creator_id = c.id and ek.kind = 'email' and ek.status <> 'invalid' and ek.value_hash is not null
    and not exists (select 1 from platform.email_suppressions es where es.recipient_hash = ek.value_hash))
)`;

/**
 * A creator with at least one email not shown to be invalid, from a card row's contact states (kind and status only, no
 * value). Customer search ranks these first (owner, 22 Nov). Having an email does not make outreach allowed: plan,
 * sender, suppression and sending rules are checked when an email is sent.
 */
export const hasUsableEmail = (states: readonly { kind: string; status: string }[]): boolean => states.some((k) => k.kind === "email" && k.status !== "invalid");
/** The same for a phone number. */
export const hasUsablePhone = (states: readonly { kind: string; status: string }[]): boolean => states.some((k) => k.kind === "phone" && k.status !== "invalid");
