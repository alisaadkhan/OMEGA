import { sql } from "drizzle-orm";
import { z } from "zod";
import { AppError, encryptSecret, sha256Hex } from "@mushin/core";
import { writeOutbox, type Db, type SystemTx } from "@mushin/db";
import { ACCOUNT_TYPES, maskContact, NICHE_TAXONOMY, handleFromCanonical, normalizeCatalogProfileUrl, normPhone, profileMatchKey, suppressedUrls } from "../creators";
import { recordStaffAudit, type StaffPrincipal } from "../staff/index";

type Meta = { ip: string | null; requestId: string | null };
const reason = z.string().trim().min(12, "Give a reason of at least 12 characters").max(500);

export const creatorFilterSchema = z.enum(["in_search", "search_incomplete", "search_missing_email", "search_missing_niche", "search_missing_location", "search_missing_metrics", "search_unverified_creator", "needs_review", "qualified", "unreachable", "unqualified", "refresh", "all", "reported", "country", "minor", "organisation", "assessment", "hidden", "trash", "wrong_contact", "no_niche", "followers"]);
export const creatorListQuerySchema = z.object({
  q: z.string().trim().max(80).default(""),
  filter: creatorFilterSchema.default("qualified"),
  /** One problem (an eligibility reason) to review on its own (owner, 25 Nov: "categories of creators based on problem"). */
  problem: z.string().regex(/^[a-z_]{3,40}$/).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  /** One creator by id, whatever page it is on (Reported Profiles' "Open in Creator Checks", owner 29 Nov). */
  id: z.uuid().optional(),
  /** One platform only (owner, 1 Dec); Facebook pages too (scope C.5, 28 Dec). */
  platform: z.enum(["instagram", "tiktok", "youtube", "facebook"]).optional(),
  niche: z.enum(NICHE_TAXONOMY).optional(),
});

const profile = z.object({ platform: z.string(), handle: z.string(), url: z.string(), followers: z.number().nullable(), countryStatus: z.string().nullable(), country: z.string().nullable(), countrySource: z.string().nullable(), bio: z.string().nullable(), verified: z.boolean().nullable() });
export const staffCreatorSchema = z.object({
  id: z.uuid(),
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
  accountType: z.string().nullable(),
  nicheMain: z.string().nullable(),
  niches: z.array(z.string()),
  assessmentStatus: z.string().nullable(),
  eligible: z.boolean(),
  hiddenBecause: z.array(z.string()),
  reports: z.number().int(),
  reportReasons: z.array(z.string()),
  profiles: z.array(profile),
  /** Links from the bio and About sections (shown as icons in Creator Checks, owner 24 Nov). */
  links: z.array(z.string()).default([]),
  /** Contacts, masked (staff never read the address here); "invalid" ones are not offered to customers. */
  contacts: z.array(z.object({ id: z.uuid(), kind: z.enum(["email", "phone"]), masked: z.string(), status: z.string(), source: z.string() })).default([]),
  /** A customer said the contact they were shown is wrong, and staff have not fixed or confirmed it yet. */
  contactReportedWrong: z.boolean().default(false),
  /** A verified owner claimed one of this creator's accounts in the creator portal (scope C.5 "Claimed" badge). */
  claimed: z.boolean().default(false),
});
export const staffCreatorListSchema = z.object({
  items: z.array(staffCreatorSchema),
  total: z.number().int(),
  counts: z.record(creatorFilterSchema, z.number().int()),
  /** Creators that do not qualify, counted per problem; a creator with two problems counts under both. */
  problems: z.record(z.string(), z.number().int()).default({}),
});

/** What staff may change on a creator; each change needs a reason and is audited. */
export const creatorEditSchema = z
  .object({
    displayName: z.string().trim().min(1).max(200).optional(),
    city: z.string().trim().max(100).nullable().optional(),
    nicheMain: z.enum(NICHE_TAXONOMY).nullable().optional(),
    accountType: z.enum(ACCOUNT_TYPES).optional(),
    reason,
  })
  .refine((b) => b.displayName !== undefined || b.city !== undefined || b.nicheMain !== undefined || b.accountType !== undefined, { message: "Change at least one field" });
export const creatorReasonSchema = z.object({ reason });
export const creatorManualSocialLinkSchema = z.object({
  sourceUrl: z.string().trim().min(8).max(500),
  profileUrl: z.string().trim().min(1).max(500),
  platform: z.enum(["instagram", "tiktok", "youtube", "facebook"]).optional(),
  reason: z.string().trim().min(12).max(500),
});
/** Staff add a contact (owner, 29 Nov: "edit them, add contact info"); "verified" when it was confirmed with the creator. */
export const creatorContactAddSchema = z
  .object({ kind: z.enum(["email", "phone"]), value: z.string().trim().min(3).max(254), verified: z.boolean().default(false), reason })
  .transform((b, ctx) => {
    const value = b.kind === "email" ? b.value.toLowerCase() : normPhone(b.value);
    if (!value || (b.kind === "email" && !z.email().safeParse(value).success)) {
      ctx.addIssue({ code: "custom", path: ["value"], message: b.kind === "email" ? "Enter a valid email address" : "Enter a phone number with 10 to 13 digits" });
      return z.NEVER;
    }
    return { ...b, value };
  });
/** Staff mark one contact right (verified) or wrong (invalid: no longer offered to customers). */
export const creatorContactSetSchema = z.object({ status: z.enum(["verified", "invalid"]), reason });
export const creatorTrashSchema = z.object({ reason, ban: z.boolean().default(false) });

const PAGE = 50;
const ORG_TYPES = sql`('CELEBRITY_PUBLIC_FIGURE', 'COMPANY_CORPORATE', 'BRAND_ACCOUNT', 'BUSINESS_STORE', 'MEDIA_PUBLICATION', 'FAN_PAGE_AGGREGATOR')`;
const SEARCH_ELIGIBLE = sql`platform.creator_is_search_eligible(c.id)`;
const SEARCH_INCOMPLETE = sql`c.status = 'active' and not ${SEARCH_ELIGIBLE}`;
const SEARCH_GAPS: Record<string, ReturnType<typeof sql>> = {
  search_missing_email: sql`not coalesce((platform.creator_contact_summary(c.id)->>'hasEmail')::boolean, false)`,
  search_missing_niche: sql`nullif(btrim(c.niche_main), '') is null or lower(btrim(c.niche_main)) = 'unknown'`,
  search_missing_location: sql`not ((nullif(btrim(c.country), '') is not null and lower(btrim(c.country)) <> 'unknown' and c.country_source is not null) or exists (select 1 from gcp.creator_profiles sp where sp.creator_id=c.id and nullif(btrim(sp.country),'') is not null and lower(btrim(sp.country)) <> 'unknown' and sp.country_status in ('pakistan','foreign')))` ,
  search_missing_metrics: sql`not exists (select 1 from gcp.creator_profiles sp where sp.creator_id=c.id and sp.followers > 0)`,
  search_unverified_creator: sql`c.account_type is distinct from 'INDIVIDUAL_CREATOR' or c.account_type_confidence is null or c.account_type_confidence not in ('medium','high') or (c.organisation_category is not null and c.organisation_override_by_staff_id is null) or (c.is_minor and c.minor_override_by_staff_id is null)`,
};
const WHERE: Record<z.infer<typeof creatorFilterSchema>, ReturnType<typeof sql>> = {
  // Sub-pages (owner, 23 Nov): each active creator is on exactly one of the first three.
  // Every creator customers can find in search (owner, 1 Dec), reachable or not.
  in_search: sql`c.status = 'active' and ${SEARCH_ELIGIBLE}`,
  search_incomplete: SEARCH_INCOMPLETE,
  search_missing_email: sql`${SEARCH_INCOMPLETE} and ${SEARCH_GAPS.search_missing_email}`,
  search_missing_niche: sql`${SEARCH_INCOMPLETE} and ${SEARCH_GAPS.search_missing_niche}`,
  search_missing_location: sql`${SEARCH_INCOMPLETE} and ${SEARCH_GAPS.search_missing_location}`,
  search_missing_metrics: sql`${SEARCH_INCOMPLETE} and ${SEARCH_GAPS.search_missing_metrics}`,
  search_unverified_creator: sql`${SEARCH_INCOMPLETE} and ${SEARCH_GAPS.search_unverified_creator}`,
  // One unique queue count, not the sum of overlapping review reasons.
  needs_review: sql`c.status in ('active','hidden') and (
    c.status='hidden'
    or (c.status='active' and c.is_minor and c.minor_override_by_staff_id is null)
    or (c.status in ('active','hidden') and coalesce(r.pending,0)>0)
    or (c.status in ('active','hidden') and c.id=any(platform.staff_wrong_contact_ids()))
    or (c.status='active' and exists(select 1 from gcp.creator_profiles p where p.creator_id=c.id and p.followers>=5000 and p.country_status in ('unknown','conflicting'))
      and not exists(select 1 from gcp.creator_profiles p where p.creator_id=c.id and p.country_status='pakistan'))
    or (c.status='active' and (c.assessment_status is null or c.assessment_status in ('pending','insufficient_data'))
      and exists(select 1 from gcp.creator_profiles p where p.creator_id=c.id and p.followers>=5000))
  )`,
  qualified: sql`c.status = 'active' and coalesce(d.eligible, false) and coalesce(d.has_contact, false)`,
  unreachable: sql`c.status = 'active' and coalesce(d.eligible, false) and not coalesce(d.has_contact, false)`,
  unqualified: sql`c.status = 'active' and not coalesce(d.eligible, false)`,
  refresh: sql`c.status = 'active' and not coalesce(d.eligible, false) and 'followers_unknown' = any(d.eligibility_reasons)`,
  all: sql`c.status in ('active', 'hidden')`,
  reported: sql`c.status in ('active', 'hidden') and r.pending > 0`,
  country: sql`c.status = 'active' and exists (select 1 from gcp.creator_profiles p where p.creator_id = c.id and p.followers >= 5000 and p.country_status in ('unknown', 'conflicting'))
    and not exists (select 1 from gcp.creator_profiles p where p.creator_id = c.id and p.country_status = 'pakistan')`,
  minor: sql`c.status = 'active' and c.is_minor and c.minor_override_by_staff_id is null`,
  organisation: sql`c.status = 'active' and (c.organisation_category is not null or (c.account_type in ${ORG_TYPES} and c.account_type_confidence in ('high', 'medium'))) and c.organisation_override_by_staff_id is null`,
  assessment: sql`c.status = 'active' and (c.assessment_status is null or c.assessment_status in ('pending', 'insufficient_data'))
    and exists (select 1 from gcp.creator_profiles p where p.creator_id = c.id and p.followers >= 5000)`,
  hidden: sql`c.status = 'hidden'`,
  // A customer said the contact they were shown was wrong (owner, 29 Nov): fix or confirm it in the editor.
  wrong_contact: sql`c.status in ('active', 'hidden') and c.id = any(platform.staff_wrong_contact_ids())`,
  trash: sql`c.status = 'trashed'`,
  // Owner, 7 Dec ("make them less"): no niche identified (customers never see these), and follower count too low or unknown.
  no_niche: sql`c.status = 'active' and c.niche_main is null`,
  followers: sql`c.status = 'active' and not coalesce(d.eligible, false) and coalesce(d.eligibility_reasons, '{}') && array['below_follower_minimum', 'below_audience_minimum', 'followers_unknown', 'followers_stale']::text[]`,
};
// Creators who meet every rule except proof of Pakistan (owner, 25 Nov: "they qualify, the problem is location; I will
// review each one myself"). A proven non-Pakistan country is not here: that is a decided fact, not a missing one.
export const LOCATION_ONLY = "location_only";
const ONLY_LOCATION = sql`cardinality(d.eligibility_reasons) > 0 and d.eligibility_reasons <@ array['country_unknown', 'country_conflicting', 'country_stale']::text[]`;
// Creators who qualify but miss something (owner, 25 Nov: "categories for creators that qualify but are missing info,
// they still qualify"). They stay searchable; these are only staff to-do lists.
export const GAPS: Record<string, ReturnType<typeof sql>> = {
  gap_niche: sql`c.niche_main is null`,
  gap_city: sql`c.city is null`,
  gap_contact: sql`not coalesce(d.has_contact, false)`,
  gap_assessment: sql`(c.assessment_status is null or c.assessment_status <> 'assessed')`,
};
const FROM = sql`gcp.creators c left join platform.staff_creator_report_counts() r on r.creator_id = c.id left join gcp.creator_search_documents d on d.creator_id = c.id`;

function nameOrHandle(text: string) {
  const term = text.replace(/^@/, "").replace(/[%_\\]/g, (m) => `\\${m}`);
  return term ? sql`(c.display_name ilike ${`%${term}%`} or exists (select 1 from gcp.creator_profiles p where p.creator_id = c.id and p.handle ilike ${`%${term}%`}))` : sql`true`;
}

/**
 * Every creator for staff, with what customers see and the open customer reports (owner, 22 Nov: "Creator Checks is
 * where all our creators show; edit every detail; highlight reported profiles"). Edits, hiding and removal are audited
 * and re-project the creator into search at once (no worker needed).
 */
export function createCreatorEditor(deps: { db: Db; encryptionKey?: Buffer; reindex: (ids: string[]) => Promise<unknown>; remove: (creatorId: string, staff: StaffPrincipal, reason: string, meta: Meta) => Promise<unknown> }) {
  const changed = async (tx: SystemTx, id: string, meta: Meta) =>
    writeOutbox(tx, { eventType: "creator.changed", aggregateType: "creator", aggregateId: id, workspaceId: null, payload: { creatorId: id }, requestId: meta.requestId });
  const exists = async (tx: SystemTx, id: string) => {
    const [c] = await tx.execute<{ status: string }>(sql`select status from gcp.creators where id = ${id} for update`);
    if (!c || !["active", "hidden"].includes(c.status)) throw new AppError("NOT_FOUND", "Creator not found");
    return c.status;
  };

  return {
    async list(q: z.infer<typeof creatorListQuerySchema>): Promise<z.infer<typeof staffCreatorListSchema>> {
      const gap = q.problem ? GAPS[q.problem] ?? SEARCH_GAPS[q.problem] : undefined;
      const where = q.id ? sql`c.id = ${q.id} and c.status in ('active', 'hidden', 'trashed')` : !q.problem ? WHERE[q.filter] : gap ? sql`${WHERE[q.filter]} and ${gap}` : q.problem === LOCATION_ONLY ? sql`${WHERE[q.filter]} and ${ONLY_LOCATION}` : sql`${WHERE[q.filter]} and ${q.problem} = any(d.eligibility_reasons)`;
      const onPlatform = q.platform ? sql`exists (select 1 from gcp.creator_profiles pp where pp.creator_id = c.id and pp.platform = ${q.platform})` : sql`true`;
      const onNiche = q.niche ? sql`${q.niche} = any(c.niches)` : sql`true`;
      const gapBase = q.filter === "unreachable" ? WHERE.unreachable : q.filter === "in_search" ? WHERE.in_search : WHERE.qualified;
      return deps.db.withSystem(async (tx) => {
        const [w] = await tx.execute<{ ids: string[] }>(sql`select platform.staff_wrong_contact_ids() ids`);
        const wrong = w?.ids ?? [];
        const items = await tx.execute<z.infer<typeof staffCreatorSchema>>(sql`
          select c.id, c.display_name as "displayName", c.avatar_url as "avatarUrl", c.city, c.country, c.public_country as "publicCountry",
            c.public_country_source as "publicCountrySource", c.status, c.hidden_reason as "hiddenReason", to_char(c.trashed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "trashedAt", c.trash_banned as "trashBanned", c.trash_reason as "trashReason", c.is_minor as "isMinor", c.minor_reason as "minorReason",
            coalesce(c.organisation_category, case when c.account_type in ${ORG_TYPES} then initcap(replace(lower(c.account_type), '_', ' ')) end) as "organisationCategory",
            c.account_type as "accountType", c.niche_main as "nicheMain", c.niches, c.assessment_status as "assessmentStatus",
            coalesce(d.eligible, false) as eligible, coalesce(d.eligibility_reasons, '{}') as "hiddenBecause",
            coalesce(r.pending, 0) as reports, coalesce(r.reasons, '{}') as "reportReasons",
            coalesce((select jsonb_agg(jsonb_build_object('platform', p.platform, 'handle', p.handle, 'url', p.canonical_url, 'followers', p.followers, 'countryStatus', p.country_status,
              'country', p.country, 'countrySource', p.country_source, 'bio', left(p.bio, 400), 'verified', p.verified) order by p.followers desc nulls last)
              from gcp.creator_profiles p where p.creator_id = c.id), '[]'::jsonb) as profiles,
            coalesce((select array_agg(l.url order by l.first_seen_at, l.url) from gcp.creator_links l where l.creator_id = c.id), '{}') as links,
            coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'kind', k.kind, 'masked', k.masked, 'status', k.status, 'source', k.source) order by k.kind, k.first_seen_at)
              from gcp.creator_contacts k where k.creator_id = c.id), '[]'::jsonb) as contacts,
            c.id = any(${`{${wrong.join(",")}}`}::uuid[]) as "contactReportedWrong", creator.creator_is_claimed(c.id) as claimed
          from ${FROM}
          where ${where} and ${onPlatform} and ${onNiche} and ${nameOrHandle(q.q)}
          order by coalesce(r.pending, 0) desc, (select max(p.followers) from gcp.creator_profiles p where p.creator_id = c.id) desc nulls last, c.id
          limit ${PAGE} offset ${q.offset}`);
        const [t] = await tx.execute<{ n: number }>(sql`select count(*)::int n from ${FROM} where ${where} and ${onPlatform} and ${onNiche} and ${nameOrHandle(q.q)}`);
        const [cnt] = await tx.execute<Record<z.infer<typeof creatorFilterSchema>, number>>(sql`select
          ${sql.join(creatorFilterSchema.options.map((f) => sql`(select count(*)::int from ${FROM} where ${WHERE[f]}) as ${sql.identifier(f)}`), sql`, `)}`);
        const problems = await tx.execute<{ r: string; n: number }>(sql`
          select r, count(*)::int n from (select d.eligibility_reasons rs from ${FROM} where ${WHERE.unqualified}) x, unnest(x.rs) r group by r
          union all select ${LOCATION_ONLY}, count(*)::int from ${FROM} where ${WHERE.unqualified} and ${ONLY_LOCATION}
          ${sql.join(Object.entries(GAPS).map(([k, g]) => sql`union all select ${k}, count(*)::int from ${FROM} where ${gapBase} and ${g}`), sql` `)}
          ${sql.join(Object.entries(SEARCH_GAPS).map(([k, g]) => sql`union all select ${k}, count(*)::int from ${FROM} where ${WHERE.search_incomplete} and ${g}`), sql` `)}`);
        return { items: [...items], total: t?.n ?? 0, problems: Object.fromEntries(problems.map((p) => [p.r, p.n])), counts: cnt ?? { no_niche: 0, followers: 0, in_search: 0, search_incomplete: 0, search_missing_email: 0, search_missing_niche: 0, search_missing_location: 0, search_missing_metrics: 0, search_unverified_creator: 0, needs_review: 0, qualified: 0, unreachable: 0, unqualified: 0, refresh: 0, all: 0, reported: 0, country: 0, minor: 0, organisation: 0, assessment: 0, hidden: 0, trash: 0, wrong_contact: 0 } };
      });
    },

    async update(staff: StaffPrincipal, id: string, body: z.infer<typeof creatorEditSchema>, meta: Meta) {
      await deps.db.withSystem(async (tx) => {
        await exists(tx, id);
        const sets = [
          body.displayName !== undefined ? sql`display_name = ${body.displayName}` : null,
          body.city !== undefined ? sql`city = ${body.city || null}` : null,
          // A staff niche is classified with high confidence; who set it and why is in the audit log.
          body.nicheMain !== undefined
            ? body.nicheMain === null
              ? sql`niche_main = null, niche_status = 'unknown', niches = '{}'`
              : sql`niche_main = ${body.nicheMain}, niche_status = 'classified', niche_confidence = 'high', niche_source = null, niches = array[${body.nicheMain}]::text[], niche_assessed_at = now()`
            : null,
          body.accountType !== undefined ? sql`account_type = ${body.accountType}, account_type_source = 'staff', account_type_confidence = 'high'` : null,
        ].filter((s): s is ReturnType<typeof sql> => s !== null);
        await tx.execute(sql`update gcp.creators set ${sql.join(sets, sql`, `)}, updated_at = now() where id = ${id}`);
        await changed(tx, id, meta);
        const { reason: why, ...fields } = body;
        await recordStaffAudit(tx, { staffId: staff.staffId, action: "catalogue.creator_edited", metadata: { creatorId: id, fields, reason: why }, ip: meta.ip, requestId: meta.requestId });
      });
      await deps.reindex([id]);
    },

    /** Add (or re-confirm) a contact; open "contact is wrong" reports on the creator are closed. */
    async addContact(staff: StaffPrincipal, id: string, body: z.infer<typeof creatorContactAddSchema>, meta: Meta) {
      const key = deps.encryptionKey;
      if (!key) throw new AppError("INTERNAL", "Contacts cannot be saved on this server.");
      await deps.db.withSystem(async (tx) => {
        await exists(tx, id);
        const verified = body.verified;
        const [row] = await tx.execute<{ id: string }>(sql`
          insert into gcp.creator_contacts (creator_id, kind, value_encrypted, value_hash, masked, trust, source, status, last_verified_at, checked_at)
          values (${id}, ${body.kind}, ${encryptSecret(body.value, key)}, ${sha256Hex(body.value.trim().toLowerCase())}, ${maskContact(body.kind, body.value)},
            ${verified ? "verified" : "likely"}, 'staff', ${verified ? "verified" : "unverified"}, ${verified ? sql`now()` : sql`null`}, ${verified ? sql`now()` : sql`null`})
          on conflict (creator_id, kind, value_hash) do update set status = excluded.status, trust = excluded.trust, last_seen_at = now(), check_detail = null,
            last_verified_at = coalesce(excluded.last_verified_at, gcp.creator_contacts.last_verified_at), checked_at = coalesce(excluded.checked_at, gcp.creator_contacts.checked_at)
          returning id`);
        await tx.execute(sql`select platform.staff_resolve_contact_reports(${id}::uuid)`);
        await changed(tx, id, meta);
        await recordStaffAudit(tx, { staffId: staff.staffId, action: "catalogue.contact_added", metadata: { creatorId: id, contactId: row?.id, kind: body.kind, verified, reason: body.reason }, ip: meta.ip, requestId: meta.requestId });
      });
      await deps.reindex([id]);
    },

    /** Mark one contact right or wrong; open "contact is wrong" reports on the creator are closed. */
    async setContact(staff: StaffPrincipal, id: string, contactId: string, body: z.infer<typeof creatorContactSetSchema>, meta: Meta) {
      await deps.db.withSystem(async (tx) => {
        await exists(tx, id);
        const verified = body.status === "verified";
        const res = await tx.execute(sql`update gcp.creator_contacts set status = ${body.status}, checked_at = now(),
            ${verified ? sql`trust = 'verified', last_verified_at = now(), check_detail = null` : sql`check_detail = 'Marked wrong by staff'`}
          where id = ${contactId} and creator_id = ${id}`);
        if ((res.count ?? 0) === 0) throw new AppError("NOT_FOUND", "Contact not found");
        await tx.execute(sql`select platform.staff_resolve_contact_reports(${id}::uuid)`);
        await changed(tx, id, meta);
        await recordStaffAudit(tx, { staffId: staff.staffId, action: verified ? "catalogue.contact_verified" : "catalogue.contact_marked_wrong", metadata: { creatorId: id, contactId, reason: body.reason }, ip: meta.ip, requestId: meta.requestId });
      });
      await deps.reindex([id]);
    },

    /**
     * Attach a social profile only after staff confirm it is linked from one of this creator's stored profiles. A
     * Facebook page (scope C.3 / C.5) is recorded as staff-added and never queued for collection: MUSHIN does not
     * collect Facebook data itself, so its audience stays empty until staff or the verified creator supply it.
     */
    async addManualSocialLink(staff: StaffPrincipal, id: string, body: z.infer<typeof creatorManualSocialLinkSchema>, meta: Meta) {
      const source = normalizeCatalogProfileUrl(body.sourceUrl);
      const rawTarget = body.profileUrl.trim();
      const handleUrl = (p: NonNullable<typeof body.platform>, h: string) =>
        p === "facebook" ? `facebook.com/${h}` : `${p}.com/${p === "instagram" ? h : `@${h}`}`;
      const target = normalizeCatalogProfileUrl(rawTarget) ?? (body.platform && /^@?[a-z0-9._-]{1,100}$/i.test(rawTarget)
        ? normalizeCatalogProfileUrl(handleUrl(body.platform, rawTarget.replace(/^@/, "")))
        : null);
      if (!source || !target) throw new AppError("VALIDATION_FAILED", "Enter valid Instagram, TikTok, YouTube or Facebook profile URLs.");
      if (body.platform && normalizeCatalogProfileUrl(rawTarget) && target.platform !== body.platform) throw new AppError("VALIDATION_FAILED", "The selected platform does not match this profile URL.");
      const facebook = target.platform === "facebook";
      if (source.platform === target.platform) throw new AppError("VALIDATION_FAILED", "The linked account must be on a different platform.");
      await deps.db.withSystem(async (tx) => {
        await exists(tx, id);
        // A removal request or a ban put this link on the do-not-re-add list: refuse before anything is written, on
        // every platform (a Facebook page is never queued for collection, so no later step would check it).
        if ((await suppressedUrls(tx, [target.canonicalUrl])).size > 0) {
          throw new AppError("CONFLICT", "This profile is on the do-not-re-add list (a removal request or a ban), so it cannot be added.");
        }
        const [evidence] = await tx.execute<{ present: boolean }>(sql`
          select exists(select 1 from gcp.creator_profiles where creator_id = ${id} and canonical_url = ${source.canonicalUrl}) present`);
        if (!evidence?.present) throw new AppError("VALIDATION_FAILED", "Choose a source profile already attached to this creator.");
        // Every spelling of one Facebook username is one page (SEC-011): compared by key, never by the stored link.
        const key = profileMatchKey(target.canonicalUrl);
        const [owned] = await tx.execute<{ creator_id: string; url: string }>(sql`
          select creator_id, canonical_url url from gcp.creator_profiles where canonical_url = ${target.canonicalUrl} or (platform = 'facebook' and gcp.profile_match_key(canonical_url) = ${key})
          union all select creator_id, url from gcp.creator_links where url = ${target.canonicalUrl} or (platform = 'facebook' and gcp.profile_match_key(url) = ${key})
          limit 1`);
        if (owned && owned.creator_id !== id) throw new AppError("CONFLICT", "That profile is already associated with a different creator. Review it manually; identities were not merged.");
        // The same page under another spelling keeps the link already stored for it: one link row, one profile.
        const stored = owned?.url ?? target.canonicalUrl;
        await tx.execute(sql`
          insert into gcp.creator_links (creator_id, platform, url, source)
          values (${id}, ${target.platform}, ${stored}, 'manual_staff_link')
          on conflict (creator_id, url) do update set last_seen_at = now(), source = 'manual_staff_link'`);
        // Reserve this canonical profile for this creator before enqueueing. The standard enrichment save will update
        // this row, so its normal path cannot accidentally create a second creator for the submitted social account.
        const handle = handleFromCanonical(target.canonicalUrl);
        await tx.execute(sql`
          insert into gcp.creator_profiles (creator_id, platform, handle, canonical_url, added_via, canonical_platform_id)
          values (${id}, ${target.platform}, ${handle}, ${target.canonicalUrl}, ${facebook ? "staff" : "catalogue"}, ${target.platformAccountId ?? null})
          on conflict do nothing`);
        const [reserved] = await tx.execute<{ creator_id: string }>(sql`
          select creator_id from gcp.creator_profiles where platform = ${target.platform}
            and (canonical_url = ${target.canonicalUrl} or (platform = 'facebook' and gcp.profile_match_key(canonical_url) = ${key}))`);
        if (!reserved || reserved.creator_id !== id) throw new AppError("CONFLICT", "That profile was linked to another creator while you were saving. Review it manually; identities were not merged.");
        if (!facebook) await writeOutbox(tx, {
          eventType: "creator.manual_social_enrichment_requested",
          aggregateType: "creator",
          aggregateId: id,
          workspaceId: null,
          payload: { creatorId: id, platform: target.platform, canonicalUrl: target.canonicalUrl, handle },
          requestId: meta.requestId,
        });
        await changed(tx, id, meta);
        await recordStaffAudit(tx, { staffId: staff.staffId, action: "catalogue.social_profile.linked_manually", targetType: "creator", targetId: id,
          metadata: { sourceUrl: source.canonicalUrl, profileUrl: target.canonicalUrl, reason: body.reason }, ip: meta.ip, requestId: meta.requestId });
      });
      await deps.reindex([id]);
    },

    async setHidden(staff: StaffPrincipal, id: string, hidden: boolean, why: string, meta: Meta) {
      await deps.db.withSystem(async (tx) => {
        const status = await exists(tx, id);
        if ((status === "hidden") === hidden) throw new AppError("CONFLICT", hidden ? "This creator is already hidden." : "This creator is not hidden.");
        await tx.execute(
          hidden
            ? sql`update gcp.creators set status = 'hidden', hidden_by_staff_id = ${staff.staffId}, hidden_reason = ${why}, hidden_at = now(), updated_at = now() where id = ${id}`
            : sql`update gcp.creators set status = 'active', hidden_by_staff_id = null, hidden_reason = null, hidden_at = null, reports_reviewed_at = now(), updated_at = now() where id = ${id}`,
        );
        await changed(tx, id, meta);
        await recordStaffAudit(tx, { staffId: staff.staffId, action: hidden ? "catalogue.creator_hidden" : "catalogue.creator_unhidden", metadata: { creatorId: id, reason: why }, ip: meta.ip, requestId: meta.requestId });
      });
      await deps.reindex([id]);
    },

    /**
     * Trash (owner, 23 Nov): out of every customer view now, restorable for 45 days, then erased by the daily job.
     * Ban also puts the creator's profile links on the do-not-re-add list at once, so no search or import adds it back.
     */
    async trash(staff: StaffPrincipal, id: string, body: z.infer<typeof creatorTrashSchema>, meta: Meta) {
      await deps.db.withSystem(async (tx) => {
        await exists(tx, id);
        await tx.execute(sql`update gcp.creators set status = 'trashed', trashed_at = now(), trashed_by_staff_id = ${staff.staffId}, trash_reason = ${body.reason},
          trash_banned = ${body.ban}, updated_at = now() where id = ${id}`);
        // Recorded on every link, also one already on the list for a removal (0163): only the CEO lifts a ban.
        if (body.ban) await tx.execute(sql`select gcp.ban_creator_links(${id}::uuid)`);
        await changed(tx, id, meta);
        await recordStaffAudit(tx, { staffId: staff.staffId, action: body.ban ? "catalogue.creator_banned" : "catalogue.creator_trashed", metadata: { creatorId: id, reason: body.reason }, ip: meta.ip, requestId: meta.requestId });
      });
      await deps.reindex([id]);
    },

    /**
     * Restore from Trash within 45 days: the creator is active again. A banned creator's links stay on the do-not-re-add
     * list for everyone (staff, a creator, its verified owner) until the CEO lifts the ban here, with a reason, logged as
     * catalogue.creator_ban_lifted (owner, 28 Dec); an Admin can restore only a creator that was trashed without a ban.
     */
    async restore(staff: StaffPrincipal, id: string, why: string, meta: Meta) {
      await deps.db.withSystem(async (tx) => {
        const [c] = await tx.execute<{ status: string; trash_banned: boolean }>(sql`select status, trash_banned from gcp.creators where id = ${id} for update`);
        if (!c || c.status !== "trashed") throw new AppError("NOT_FOUND", "This creator is not in Trash.");
        // A ban is its do-not-re-add entries as well as the flag: either one makes the restore a ban lift (review, 28 Dec).
        const [entries] = await tx.execute<{ banned: boolean }>(sql`select exists(select 1 from gcp.creator_suppressions where banned_creator_id = ${id}::uuid) banned`);
        const banned = c.trash_banned || entries?.banned === true;
        if (banned && staff.role !== "super_admin") throw new AppError("FORBIDDEN", "Only the CEO can lift a ban.", { reason: "ban_lift_ceo_only" });
        const [lifted] = banned ? await tx.execute<{ n: number }>(sql`select platform.staff_lift_ban(${id}::uuid) n`) : [];
        await tx.execute(sql`update gcp.creators set status = 'active', trashed_at = null, trashed_by_staff_id = null, trash_reason = null, trash_banned = false, updated_at = now() where id = ${id}`);
        await changed(tx, id, meta);
        await recordStaffAudit(tx, { staffId: staff.staffId, action: banned ? "catalogue.creator_ban_lifted" : "catalogue.creator_restored",
          metadata: { creatorId: id, reason: why, ...(banned ? { linksLifted: lifted?.n ?? 0 } : {}) }, ip: meta.ip, requestId: meta.requestId });
      });
      await deps.reindex([id]);
    },

    async remove(staff: StaffPrincipal, id: string, why: string, meta: Meta) {
      await deps.db.withSystem((tx) => exists(tx, id));
      await deps.remove(id, staff, why, meta);
      await deps.reindex([id]);
    },
  };
}
