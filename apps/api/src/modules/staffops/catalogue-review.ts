import { sql } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "@mushin/core";
import { writeOutbox, type Db, type SystemTx } from "@mushin/db";
import { bulkRefreshProfileCountries } from "../creators/index";
import { recordStaffAudit, type StaffPrincipal } from "../staff/index";

type Meta = { ip: string | null; requestId: string | null };

/** Profiles below this many followers are not worth a staff review (owner directive 2026-11-03, addendum item 4). */
export const REVIEW_MIN_FOLLOWERS = 5_000;

export const reviewKindSchema = z.enum(["country", "minor", "organisation", "assessment"]);
export type ReviewKind = z.infer<typeof reviewKindSchema>;

export const catalogueSearchQuerySchema = z.object({ q: z.string().trim().max(80).default(""), offset: z.coerce.number().int().min(0).max(100_000).default(0) });
export const reviewQuerySchema = z.object({ kind: reviewKindSchema.default("country"), q: z.string().trim().max(80).default(""), offset: z.coerce.number().int().min(0).max(100_000).default(0) });

const profileSchema = z.object({
  platform: z.string(),
  handle: z.string(),
  url: z.string(),
  followers: z.number().nullable(),
  countryStatus: z.string().nullable(),
  country: z.string().nullable(),
  countrySource: z.string().nullable(),
  bio: z.string().nullable(),
});
export const reviewItemSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  publicCountry: z.string().nullable(),
  publicCountrySource: z.string().nullable(),
  isMinor: z.boolean(),
  minorReason: z.string().nullable(),
  organisationCategory: z.string().nullable(),
  /** The creator's own price for one video in PKR (owner, 10 Dec). */
  ratePerVideoPkr: z.number().int().nullable().default(null),
  assessmentStatus: z.string().nullable(),
  profiles: z.array(profileSchema),
});
export const reviewListSchema = z.object({ items: z.array(reviewItemSchema), total: z.number().int(), counts: z.record(reviewKindSchema, z.number().int()) });
/** The whole catalogue for staff (owner, 22 Nov): each creator, plus whether customers can find them and why not. */
export const catalogueItemSchema = reviewItemSchema.extend({ eligible: z.boolean(), hiddenBecause: z.array(z.string()) });
export const catalogueSearchSchema = z.object({ items: z.array(catalogueItemSchema), total: z.number().int() });

/** Evidence is required: a country is never set from a name, a face or a language (owner rule), only from a source. */
export const setCountrySchema = z.object({
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Use a two-letter country code, e.g. PK"),
  evidence: z.string().trim().min(12, "Say where this comes from (a link or a short note)").max(400),
});
export const clearMinorSchema = z.object({ reason: z.string().trim().min(12, "Say why this creator is not a minor").max(500) });
export const clearOrganisationSchema = z.object({ reason: z.string().trim().min(12, "Say why this account is a person, not an organisation").max(500) });

const KIND_WHERE: Record<ReviewKind, ReturnType<typeof sql>> = {
  country: sql`exists (select 1 from gcp.creator_profiles p where p.creator_id = c.id and p.followers >= ${REVIEW_MIN_FOLLOWERS} and p.country_status in ('unknown', 'conflicting'))
    and not exists (select 1 from gcp.creator_profiles p where p.creator_id = c.id and p.country_status = 'pakistan')`,
  minor: sql`c.is_minor and c.minor_override_by_staff_id is null`,
  organisation: sql`((c.organisation_category is not null or (c.account_type in ('CELEBRITY_PUBLIC_FIGURE', 'COMPANY_CORPORATE', 'BRAND_ACCOUNT', 'BUSINESS_STORE', 'MEDIA_PUBLICATION', 'FAN_PAGE_AGGREGATOR') and c.account_type_confidence in ('high', 'medium'))) and c.organisation_override_by_staff_id is null)`,
  assessment: sql`(c.assessment_status is null or c.assessment_status in ('pending', 'insufficient_data'))
    and exists (select 1 from gcp.creator_profiles p where p.creator_id = c.id and p.followers >= ${REVIEW_MIN_FOLLOWERS})`,
};

const PAGE = 50;

/** Creators whose name or any handle contains the text; a typed % or _ is matched literally, not as a wildcard. */
function nameOrHandle(text: string) {
  const term = text.replace(/^@/, "").replace(/[%_\\]/g, (m) => `\\${m}`);
  return term ? sql`(c.display_name ilike ${`%${term}%`} or exists (select 1 from gcp.creator_profiles p where p.creator_id = c.id and p.handle ilike ${`%${term}%`}))` : sql`true`;
}

/** One creator as staff see it: identity, flags and every profile (shared by the review queues and the catalogue search). */
const ITEM_COLUMNS = sql.raw(`c.id, c.display_name as "displayName", c.avatar_url as "avatarUrl", c.city, c.country,
            c.public_country as "publicCountry", c.public_country_source as "publicCountrySource",
            c.is_minor as "isMinor", c.minor_reason as "minorReason", c.rate_per_video_pkr as "ratePerVideoPkr", coalesce(c.organisation_category, case when c.account_type in ('CELEBRITY_PUBLIC_FIGURE', 'COMPANY_CORPORATE', 'BRAND_ACCOUNT', 'BUSINESS_STORE', 'MEDIA_PUBLICATION', 'FAN_PAGE_AGGREGATOR') then initcap(replace(lower(c.account_type), '_', ' ')) end) as "organisationCategory", c.assessment_status as "assessmentStatus",
            coalesce((select jsonb_agg(jsonb_build_object('platform', p.platform, 'handle', p.handle, 'url', p.canonical_url, 'followers', p.followers,
              'countryStatus', p.country_status, 'country', p.country, 'countrySource', p.country_source, 'bio', left(p.bio, 400)) order by p.followers desc nulls last)
              from gcp.creator_profiles p where p.creator_id = c.id), '[]'::jsonb) as profiles`);

/**
 * Catalogue review for staff (owner directive 2026-11-03, addendum item 4): creators with a sizeable profile whose country
 * is unknown or conflicting, possible minors, and creators still awaiting an assessment. A staff country decision is a
 * public-record country with the staff member's evidence (never the creator's own confirmation); clearing a minor flag
 * records who and why. Each change re-decides the profiles' countries, re-projects search and is audited.
 */
export function createCatalogueReview(deps: { db: Db }) {
  async function counts(tx: SystemTx): Promise<Record<ReviewKind, number>> {
    const [r] = await tx.execute<Record<ReviewKind, number>>(sql`
      select
        (select count(*)::int from gcp.creators c where c.status = 'active' and ${KIND_WHERE.country}) as country,
        (select count(*)::int from gcp.creators c where c.status = 'active' and ${KIND_WHERE.minor}) as minor,
        (select count(*)::int from gcp.creators c where c.status = 'active' and ${KIND_WHERE.organisation}) as organisation,
        (select count(*)::int from gcp.creators c where c.status = 'active' and ${KIND_WHERE.assessment}) as assessment`);
    return r ?? { country: 0, minor: 0, organisation: 0, assessment: 0 };
  }

  async function active(tx: SystemTx, id: string): Promise<void> {
    const [c] = await tx.execute<{ id: string }>(sql`select id from gcp.creators where id = ${id} and status = 'active' for update`);
    if (!c) throw new AppError("NOT_FOUND", "Creator not found");
  }

  return {
    async list(q: z.infer<typeof reviewQuerySchema>): Promise<z.infer<typeof reviewListSchema>> {
      return deps.db.withSystem(async (tx) => {
        const items = await tx.execute<z.infer<typeof reviewItemSchema>>(sql`
          select ${ITEM_COLUMNS}
          from gcp.creators c
          where c.status = 'active' and ${KIND_WHERE[q.kind]} and ${nameOrHandle(q.q)}
          order by (select max(p.followers) from gcp.creator_profiles p where p.creator_id = c.id) desc nulls last, c.id
          limit ${PAGE} offset ${q.offset}`);
        const n = await counts(tx);
        // With a search, the total is the matches in this queue; the tab counts stay the whole queues.
        const total = q.q
          ? ((await tx.execute<{ n: number }>(sql`select count(*)::int n from gcp.creators c where c.status = 'active' and ${KIND_WHERE[q.kind]} and ${nameOrHandle(q.q)}`))[0]?.n ?? 0)
          : n[q.kind];
        return { items: [...items], total, counts: n };
      });
    },

    /**
     * Any active creator by name or handle (owner, 22 Nov: the whole catalogue from the staff console), largest first,
     * with whether customers can find them in search.
     */
    async search(q: z.infer<typeof catalogueSearchQuerySchema>): Promise<z.infer<typeof catalogueSearchSchema>> {
      const match = nameOrHandle(q.q);
      return deps.db.withSystem(async (tx) => {
        const items = await tx.execute<z.infer<typeof catalogueItemSchema>>(sql`
          select ${ITEM_COLUMNS}, coalesce(d.eligible, false) as eligible, coalesce(d.eligibility_reasons, '{}') as "hiddenBecause"
          from gcp.creators c left join gcp.creator_search_documents d on d.creator_id = c.id
          where c.status = 'active' and ${match}
          order by (select max(p.followers) from gcp.creator_profiles p where p.creator_id = c.id) desc nulls last, c.id
          limit ${PAGE} offset ${q.offset}`);
        const [n] = await tx.execute<{ n: number }>(sql`select count(*)::int n from gcp.creators c where c.status = 'active' and ${match}`);
        return { items: [...items], total: n?.n ?? 0 };
      });
    },

    async setCountry(staff: StaffPrincipal, id: string, body: z.infer<typeof setCountrySchema>, meta: Meta) {
      return deps.db.withSystem(async (tx) => {
        await active(tx, id);
        const source = `Staff review: ${body.evidence}`.slice(0, 500);
        await tx.execute(sql`update gcp.creators set public_country = ${body.country}, public_country_source = ${source}, public_country_at = now(), updated_at = now() where id = ${id}`);
        const changed = await bulkRefreshProfileCountries(tx, [id], { source: "staff" });
        await writeOutbox(tx, { eventType: "creator.changed", aggregateType: "creator", aggregateId: id, workspaceId: null, payload: { creatorId: id }, requestId: meta.requestId });
        await recordStaffAudit(tx, { staffId: staff.staffId, action: "catalogue.country_set", metadata: { creatorId: id, country: body.country, evidence: body.evidence, changed: changed.length }, ip: meta.ip, requestId: meta.requestId });
        return { changed: changed.map((c) => ({ platform: c.platform, from: c.from, to: c.to.status })) };
      });
    },

    /** A person wrongly taken for an organisation by their platform category (0072): back in search, with who and why. */
    async clearOrganisation(staff: StaffPrincipal, id: string, body: z.infer<typeof clearOrganisationSchema>, meta: Meta) {
      return deps.db.withSystem(async (tx) => {
        await active(tx, id);
        const rows = await tx.execute<{ id: string }>(sql`
          update gcp.creators set organisation_override_by_staff_id = ${staff.staffId}, organisation_override_reason = ${body.reason}, updated_at = now()
          where id = ${id} and organisation_category is not null and organisation_override_by_staff_id is null returning id`);
        if (rows.length === 0) throw new AppError("CONFLICT", "This account is not marked as an organisation.");
        await writeOutbox(tx, { eventType: "creator.changed", aggregateType: "creator", aggregateId: id, workspaceId: null, payload: { creatorId: id }, requestId: meta.requestId });
        await recordStaffAudit(tx, { staffId: staff.staffId, action: "catalogue.organisation_cleared", metadata: { creatorId: id, reason: body.reason }, ip: meta.ip, requestId: meta.requestId });
        return { cleared: true as const };
      });
    },

    async clearMinor(staff: StaffPrincipal, id: string, body: z.infer<typeof clearMinorSchema>, meta: Meta) {
      return deps.db.withSystem(async (tx) => {
        await active(tx, id);
        const rows = await tx.execute<{ id: string }>(sql`
          update gcp.creators set minor_override_by_staff_id = ${staff.staffId}, minor_override_reason = ${body.reason}, updated_at = now()
          where id = ${id} and is_minor and minor_override_by_staff_id is null returning id`);
        if (rows.length === 0) throw new AppError("CONFLICT", "This creator is not flagged as a possible minor.");
        await writeOutbox(tx, { eventType: "creator.changed", aggregateType: "creator", aggregateId: id, workspaceId: null, payload: { creatorId: id }, requestId: meta.requestId });
        await recordStaffAudit(tx, { staffId: staff.staffId, action: "catalogue.minor_cleared", metadata: { creatorId: id, reason: body.reason }, ip: meta.ip, requestId: meta.requestId });
        return { cleared: true as const };
      });
    },
  };
}
