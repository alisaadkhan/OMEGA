import { z } from "zod";

/** The staff creator list (GET /admin/v1/catalogue/all), mirrored from the API's staffCreatorListSchema. */
export const profileSchema = z.object({
  platform: z.string(),
  handle: z.string(),
  url: z.string(),
  followers: z.number().nullable(),
  countryStatus: z.string().nullable(),
  country: z.string().nullable(),
  countrySource: z.string().nullable(),
  bio: z.string().nullable(),
  verified: z.boolean().nullable(),
});
export const staffCreatorSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  publicCountry: z.string().nullable(),
  publicCountrySource: z.string().nullable(),
  status: z.string(),
  hiddenReason: z.string().nullable(),
  trashedAt: z.string().nullable(),
  trashBanned: z.boolean(),
  trashReason: z.string().nullable(),
  isMinor: z.boolean(),
  minorReason: z.string().nullable(),
  organisationCategory: z.string().nullable(),
  ratePerVideoPkr: z.number().int().nullable().default(null),
  accountType: z.string().nullable(),
  nicheMain: z.string().nullable(),
  niches: z.array(z.string()),
  assessmentStatus: z.string().nullable(),
  eligible: z.boolean(),
  hiddenBecause: z.array(z.string()),
  reports: z.number(),
  reportReasons: z.array(z.string()),
  profiles: z.array(profileSchema),
  links: z.array(z.string()).default([]),
  contacts: z.array(z.object({ id: z.string(), kind: z.enum(["email", "phone"]), masked: z.string(), status: z.string(), source: z.string() })).default([]),
  contactReportedWrong: z.boolean().default(false),
  /** A verified owner claimed one of this creator's accounts (scope C.5 "Claimed" badge). */
  claimed: z.boolean().default(false),
});
export type StaffCreator = z.infer<typeof staffCreatorSchema>;
/** Days before a trashed creator is erased (API TRASH_KEEP_DAYS). */
export const TRASH_DAYS = 45;
export const trashDaysLeft = (trashedAt: string | null): number | null =>
  trashedAt === null ? null : Math.max(0, TRASH_DAYS - Math.floor((Date.now() - new Date(trashedAt).getTime()) / 86_400_000));
export const FILTERS = ["in_search", "search_incomplete", "search_missing_email", "search_missing_niche", "search_missing_location", "search_missing_metrics", "search_unverified_creator", "needs_review", "qualified", "unreachable", "unqualified", "refresh", "country", "organisation", "assessment", "minor", "reported", "wrong_contact", "hidden", "trash", "all", "no_niche", "followers"] as const;
export type Filter = (typeof FILTERS)[number];
export const staffCreatorListSchema = z.object({ items: z.array(staffCreatorSchema), total: z.number(), counts: z.record(z.enum(FILTERS), z.number()), problems: z.record(z.string(), z.number()).default({}) });

export const FILTER_LABEL: Record<Filter, string> = {
  in_search: "In search",
  search_incomplete: "Search incomplete",
  search_missing_email: "Missing email",
  search_missing_niche: "No niche",
  search_missing_location: "Missing location",
  search_missing_metrics: "Missing followers",
  search_unverified_creator: "Not a creator / Unverified",
  needs_review: "Needs review",
  qualified: "Qualifies",
  unreachable: "Not approachable",
  unqualified: "Doesn't qualify",
  refresh: "Follower count unknown",
  country: "Location not proven",
  organisation: "Not a creator",
  assessment: "Not assessed yet",
  minor: "Possible minor",
  reported: "Reported by customers",
  wrong_contact: "Contact reported wrong",
  hidden: "Hidden by staff",
  trash: "Trash",
  all: "All",
  no_niche: "No niche",
  followers: "Follower count",
};
/**
 * The tabs (owner, 7 Dec: "make them less"). "review" groups the checks that still need a person: location, minors,
 * reports, wrong contacts, staff-hidden and not yet assessed; it opens on the first that has creators.
 */
export const TABS = ["in_search", "search_incomplete", "search_missing_email", "search_missing_niche", "search_missing_location", "search_missing_metrics", "search_unverified_creator", "unreachable", "no_niche", "followers", "unqualified", "organisation", "needs_review", "trash"] as const;
export const REVIEW_FILTERS = ["country", "minor", "reported", "wrong_contact", "hidden", "assessment"] as const satisfies readonly Filter[];
/** What each sub-page holds, shown under the page tabs. */
export const FILTER_HELP: Record<Filter, string> = {
  in_search: "Every creator customers can find in search right now, with or without an email or phone.",
  search_incomplete: "Active creators kept for staff and enrichment, grouped by the field each profile needs before customer search.",
  search_missing_email: "Active creators failing search eligibility because they have no valid, unsuppressed contact email.",
  search_missing_niche: "Active creators failing search eligibility because their primary niche is missing or unknown.",
  search_missing_location: "Active creators failing search eligibility because no verified country is recorded.",
  search_missing_metrics: "Active creators failing search eligibility because no profile has a follower or subscriber count above zero.",
  search_unverified_creator: "Active creators failing search eligibility because creator classification or required verification is incomplete.",
  needs_review: "Unique active or hidden creators needing at least one staff review; each creator is counted once.",
  qualified: "Customers can find these creators, and they have an email or phone.",
  unreachable: "They qualify but have no email or phone yet, so customers cannot approach them.",
  unqualified: "They do not meet a rule yet: follower count unknown, Pakistan not proven, or a brand page. Review them here.",
  refresh: "Their follower count is unknown: refresh the numbers before deciding.",
  country: "Pakistan is not proven for these profiles. Confirm the country with evidence.",
  organisation: "Brand pages, stores and organisations, not creators. Mark real people as a person.",
  assessment: "Not assessed yet, or not enough data to assess.",
  minor: "Possible minors, kept out of customer views until cleared.",
  reported: "Customers reported something about these creators.",
  wrong_contact: "A customer said the email or phone they were shown is wrong. Fix it or confirm it.",
  hidden: "Hidden from customers by staff.",
  trash: "Restorable for 45 days, then erased for good.",
  all: "Every creator that is not in Trash.",
  no_niche: "No niche identified yet, so customers cannot find them. Set the niche.",
  followers: "They don't qualify on followers: below the minimum, or the count is unknown or old. Refresh the numbers before deciding.",
};

/** The canonical niche taxonomy (API creators/terminology NICHE_TAXONOMY). */
export const NICHES = ["Bridal", "Fashion", "Beauty", "Tech", "Food", "Travel", "Comedy", "Finance", "Wellness", "Lifestyle", "Education & How-to", "Gaming", "History", "Literature", "Agriculture", "Business & Ecommerce", "Automotive", "Religion", "Music", "News & Commentary", "Sports", "Entertainment", "Real Estate", "Arts & Design"] as const;

export const ACCOUNT_TYPES: { id: string; label: string }[] = [
  { id: "INDIVIDUAL_CREATOR", label: "Individual creator (a person)" },
  { id: "CELEBRITY_PUBLIC_FIGURE", label: "Celebrity / public figure" },
  { id: "BRAND_ACCOUNT", label: "Brand" },
  { id: "BUSINESS_STORE", label: "Business / store" },
  { id: "COMPANY_CORPORATE", label: "Company" },
  { id: "MEDIA_PUBLICATION", label: "Media / publisher" },
  { id: "FAN_PAGE_AGGREGATOR", label: "Fan page / aggregator" },
  { id: "UNKNOWN", label: "Not decided" },
];

export const REPORT_REASON: Record<string, string> = {
  not_individual_creator: "Not an individual creator",
  wrong_location: "Wrong location",
  wrong_niche: "Wrong niche",
  broken_profile: "Broken profile",
  other: "Other",
};

/** Why a creator is not in customer search, in plain words. */
export const HIDDEN: Record<string, string> = {
  below_follower_minimum: "under 10,000 followers",
  followers_unknown: "follower count unknown",
  followers_stale: "follower count older than 90 days",
  inactive: "no post in 90 days",
  invalid_profile_url: "not an own profile link",
  profile_not_found: "profile not found",
  profile_private: "private profile",
  no_profile: "no profile",
  minor_protected: "possible minor",
  account_not_individual_creator: "not an individual creator",
  creator_not_active: "hidden or removed",
  country_unknown: "country unknown",
  country_conflicting: "conflicting country",
  country_not_pakistan: "not in Pakistan",
  country_stale: "country evidence out of date",
  location_only: "only location unproven",
};

/** A problem as a category name ("Country unknown"); an unknown code is shown readable rather than hidden. */
export const problemLabel = (r: string) => {
  const t = HIDDEN[r] ?? r.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export const fmtFollowers = (n: number | null) => (n === null ? "—" : n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${Math.round(n / 1_000)}K` : String(n));
