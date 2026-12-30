import { sql, type SQL } from "drizzle-orm";
import type { CreatorMarketplace, CreatorOwnReviews, CreatorPortalData, CreatorProfileFields, CreatorRateTier, DemographicsBreakdown } from "@mushin/contracts";
import type { SystemTx } from "@mushin/db";
import { checkLink, maskLeaks, type LeakKind } from "./contact-leakage";
import { AppError } from "@mushin/core";

/**
 * The creator's own data (Stage 2, draft promotion). Before verification every edit is a draft (creator.profile_drafts,
 * fields limited by the database to the editable list); once an account is a verified anchor its drafts are published
 * and later edits publish at once. Nothing here writes a MUSHIN-measured field (followers, engagement, badges, minor
 * status, reliability): those columns live in gcp.* and only the catalogue pipeline and staff change them.
 */
export type PortalCtx = {
  accountId: string;
  userId: string;
  /** Where drafts are kept: the verified anchor, else the newest open claim. Null = nothing claimed yet. */
  draftClaimId: string | null;
  /** The verified anchor's catalogue creator; null while unverified (edits stay drafts). */
  creatorId: string | null;
  /** owner = an owner claim (not a manager): only a verified owner publishes a profile's audience numbers. */
  profiles: { profileId: string; platform: "instagram" | "tiktok" | "youtube" | "facebook"; handle: string; verified: boolean; owner: boolean }[];
};

type DraftField = "bio" | "languages" | "city" | "country" | "niches" | "brand_safety" | "availability" | "rates" | "demographics" | "portfolio";
type PortfolioInput = { title: string; url: string | null; platform: string | null; description: string; position: number };
type DemographicsDraft = { profileId: string; breakdown: DemographicsBreakdown }[];

/** Contact details in what brands will read: masked, and logged for staff (never a warning by itself). */
export async function maskForBrands(tx: SystemTx, o: { userId: string; text: string; context: "creator_bio" | "portfolio" | "creator_reply"; contextId?: string | null; kinds?: readonly LeakKind[] }): Promise<{ text: string; masked: boolean }> {
  const m = maskLeaks(o.text, o.kinds);
  if (m.kinds.length === 0) return { text: o.text, masked: false };
  await logLeak(tx, { actor: "creator", userId: o.userId, workspaceId: null, context: o.context, contextId: o.contextId ?? null, kinds: m.kinds, excerpt: m.text });
  return { text: m.text, masked: true };
}

export async function logLeak(tx: SystemTx, e: { actor: "brand" | "creator"; userId: string; workspaceId: string | null; context: string; contextId: string | null; kinds: LeakKind[]; excerpt: string }): Promise<void> {
  await tx.execute(sql`
    insert into platform.leakage_events (actor, user_id, workspace_id, context, context_id, kinds, masked_excerpt)
    values (${e.actor}, ${e.userId}, ${e.workspaceId}, ${e.context}, ${e.contextId}, ${textArray(e.kinds.slice(0, 5))}, ${e.excerpt.slice(0, 600)})`);
}

const BIO_KINDS: readonly LeakKind[] = ["phone", "email", "messaging_link", "payment_link"];

/** Escrow order text the other side reads (Stage 3): contact details hidden, the attempt logged for the same staff review. */
export async function maskOrderText(tx: SystemTx, o: { actor: "brand" | "creator"; userId: string; workspaceId: string | null; text: string; context: "order_message" | "order_review"; contextId: string | null }): Promise<string> {
  const m = maskLeaks(o.text, BIO_KINDS);
  if (m.kinds.length) await logLeak(tx, { actor: o.actor, userId: o.userId, workspaceId: o.workspaceId, context: o.context, contextId: o.contextId, kinds: m.kinds, excerpt: m.text });
  return m.kinds.length ? m.text : o.text;
}

/**
 * Delivery links the other side opens (security review of 9449390): only the canonical https form is kept, and a link
 * that is itself a contact or payment link (wa.me, a wallet, an address hidden in its path), however written, is dropped
 * and logged like masked text. Unreadable addresses are refused.
 */
export async function maskOrderLinks(tx: SystemTx, o: { actor: "brand" | "creator"; userId: string; workspaceId: string | null; links: readonly string[]; contextId: string | null }): Promise<{ links: string[]; hidden: LeakKind[] }> {
  const keep = new Set<string>();
  const hidden = new Set<LeakKind>();
  const hosts: string[] = [];
  for (const raw of o.links) {
    const r = checkLink(raw);
    if (r.kinds.length) {
      for (const k of r.kinds) hidden.add(k);
      hosts.push(r.host ?? "unreadable address");
    } else if (r.href) keep.add(r.href);
    else throw new AppError("VALIDATION_FAILED", "Use full https:// links to the work.", { reason: "link" });
  }
  if (hidden.size) await logLeak(tx, { actor: o.actor, userId: o.userId, workspaceId: o.workspaceId, context: "order_message", contextId: o.contextId, kinds: [...hidden], excerpt: `Delivery link removed (${hosts.join(", ")})` });
  return { links: [...keep], hidden: [...hidden] };
}

/**
 * Published rows count only while their author is an active account with a verified claim on the creator (security
 * review, 26 Dec): a suspended impersonator's text never shows to, or merges into, the real owner's profile.
 */
const verifiedAuthor = (account: SQL, creator: SQL) => sql`exists (
  select 1 from creator.claims vk join gcp.creator_profiles vp on vp.id = vk.profile_id join creator.accounts va on va.id = vk.account_id
  where va.id = ${account} and va.status = 'active' and vp.creator_id = ${creator} and vk.state in ('verified_anchor', 'auto_verified_via_anchor'))`;

/** Every free-text value brands read goes through the masker, not only the bio (security review, 26 Dec). */
function brandText(tx: SystemTx, userId: string, context: "creator_bio" | "portfolio") {
  let masked = false;
  const one = async (text: string): Promise<string> => {
    if (!text) return text;
    const m = await maskForBrands(tx, { userId, text, context, kinds: BIO_KINDS });
    masked ||= m.masked;
    return m.text;
  };
  const many = async (list: readonly string[]): Promise<string[]> => { const out: string[] = []; for (const t of list) out.push(await one(t)); return out; };
  /** A link that is itself a contact or payment link (wa.me, a wallet), however written, is dropped, not shown masked. */
  const link = async (url: string | null): Promise<string | null> => {
    if (!url) return url;
    const r = checkLink(url);
    if (r.kinds.length) {
      masked = true;
      await logLeak(tx, { actor: "creator", userId, workspaceId: null, context, contextId: null, kinds: r.kinds, excerpt: `Link removed (${r.host ?? "unreadable address"})` });
    }
    return r.href;
  };
  return { one, many, link, masked: () => masked };
}

async function upsertDraft(tx: SystemTx, claimId: string, field: DraftField, value: unknown): Promise<void> {
  await tx.execute(sql`
    insert into creator.profile_drafts (claim_id, field, value) values (${claimId}, ${field}, ${JSON.stringify(value)}::jsonb)
    on conflict (claim_id, field) where status = 'draft' do update set value = excluded.value, updated_at = now()`);
}

async function openDrafts(tx: SystemTx, accountId: string): Promise<Map<DraftField, unknown>> {
  const rows = await tx.execute<{ field: DraftField; value: unknown }>(sql`
    select distinct on (d.field) d.field, d.value from creator.profile_drafts d join creator.claims k on k.id = d.claim_id
    where k.account_id = ${accountId} and d.status = 'draft' order by d.field, d.updated_at desc`);
  return new Map(rows.map((r) => [r.field, r.value]));
}

const NO_PROFILE: CreatorProfileFields = { bio: null, languages: [], city: null, country: null, niches: [], brandSafety: [] };

export async function readPortal(tx: SystemTx, c: PortalCtx): Promise<CreatorPortalData> {
  const drafts = await openDrafts(tx, c.accountId);
  const [pub] = c.creatorId
    ? await tx.execute<{ bio: string | null; languages: string[]; city: string | null; country: string | null; niches: string[]; brand_safety: string[]; updated_at: string }>(sql`
        select bio, languages, city, country, niches, brand_safety, updated_at from creator.public_profiles pp
        where pp.creator_id = ${c.creatorId} and ${verifiedAuthor(sql.raw("pp.account_id"), sql.raw("pp.creator_id"))}`)
    : [];
  const published: CreatorProfileFields = pub ? { bio: pub.bio, languages: pub.languages, city: pub.city, country: pub.country, niches: pub.niches, brandSafety: pub.brand_safety } : NO_PROFILE;
  const fields: CreatorProfileFields = {
    bio: drafts.has("bio") ? (drafts.get("bio") as string | null) : published.bio,
    languages: (drafts.get("languages") as string[] | undefined) ?? published.languages,
    city: drafts.has("city") ? (drafts.get("city") as string | null) : published.city,
    country: drafts.has("country") ? (drafts.get("country") as string | null) : published.country,
    niches: (drafts.get("niches") as string[] | undefined) ?? published.niches,
    brandSafety: (drafts.get("brand_safety") as string[] | undefined) ?? published.brandSafety,
  };
  const staged = ["bio", "languages", "city", "country", "niches", "brand_safety"].some((f) => drafts.has(f as DraftField));

  const [card] = c.creatorId ? await tx.execute<{ tiers: CreatorRateTier[] }>(sql`
    select tiers from creator.rate_cards rc where rc.creator_id = ${c.creatorId} and ${verifiedAuthor(sql.raw("rc.account_id"), sql.raw("rc.creator_id"))}`) : [];
  const rates = (drafts.get("rates") as CreatorRateTier[] | undefined) ?? card?.tiers ?? [];

  const demoDraft = (drafts.get("demographics") as DemographicsDraft | undefined) ?? [];
  const ids = c.profiles.map((p) => p.profileId);
  const demo = ids.length
    ? await tx.execute<{ profile_id: string; status: "self_reported" | "pending_verification" | "verified" | "rejected"; breakdown: DemographicsBreakdown; review_note: string | null }>(sql`
        select profile_id, status, breakdown, review_note from creator.demographics d
        where d.profile_id in ${ids} and ${verifiedAuthor(sql.raw("d.account_id"), sql`(select creator_id from gcp.creator_profiles where id = d.profile_id)`)}`)
    : [];
  const byProfile = new Map(demo.map((d) => [d.profile_id, d]));

  const items = c.creatorId
    ? await tx.execute<{ id: string; kind: "creator_added" | "mushin_order"; title: string; url: string | null; platform: string | null; description: string | null; position: number; created_at: string }>(sql`
        select id, kind, title, url, platform, description, position, created_at from creator.portfolio_items pi
        where pi.creator_id = ${c.creatorId} and ${verifiedAuthor(sql.raw("pi.account_id"), sql.raw("pi.creator_id"))} order by position, created_at`)
    : [];
  const portfolioDraft = drafts.get("portfolio") as PortfolioInput[] | undefined;

  return {
    profile: { fields, staged, publishedAt: pub?.updated_at ? new Date(pub.updated_at).toISOString() : null },
    rates: { tiers: rates, staged: drafts.has("rates") },
    demographics: c.profiles.map((p) => {
      const draft = demoDraft.find((d) => d.profileId === p.profileId);
      const saved = byProfile.get(p.profileId);
      return { profileId: p.profileId, platform: p.platform, handle: p.handle, status: saved?.status ?? null, breakdown: draft?.breakdown ?? saved?.breakdown ?? null, staged: Boolean(draft), reviewNote: saved?.review_note ?? null };
    }),
    portfolio: {
      staged: Boolean(portfolioDraft),
      items: portfolioDraft
        ? portfolioDraft.map((i, n) => ({ ...i, platform: (i.platform as "website" | null) ?? null, id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, kind: "creator_added" as const, createdAt: new Date(0).toISOString() }))
        : items.map((i) => ({ id: i.id, kind: i.kind, title: i.title, url: i.url, platform: (i.platform as "website" | null) ?? null, description: i.description ?? "", position: i.position, createdAt: new Date(i.created_at).toISOString() })),
    },
  };
}

/** A text[] parameter: drizzle would expand a JS array into a row, `($1, $2)`, or `()` when empty. */
const textArray = (list: readonly string[]) => (list.length ? sql`array[${sql.join(list.map((v) => sql`${v}`), sql`, `)}]::text[]` : sql`'{}'::text[]`);

async function publishProfile(tx: SystemTx, c: PortalCtx, f: CreatorProfileFields): Promise<boolean> {
  const t = brandText(tx, c.userId, "creator_bio");
  const bio = f.bio ? await t.one(f.bio) : null;
  const city = f.city ? await t.one(f.city) : null;
  const [languages, niches, brandSafety] = [await t.many(f.languages ?? []), await t.many(f.niches ?? []), await t.many(f.brandSafety ?? [])];
  await tx.execute(sql`
    insert into creator.public_profiles (creator_id, account_id, bio, languages, city, country, niches, brand_safety)
    values (${c.creatorId}, ${c.accountId}, ${bio}, ${textArray(languages)}, ${city}, ${f.country ?? null}, ${textArray(niches)}, ${textArray(brandSafety)})
    on conflict (creator_id) do update set account_id = excluded.account_id, bio = excluded.bio, languages = excluded.languages, city = excluded.city,
      country = excluded.country, niches = excluded.niches, brand_safety = excluded.brand_safety, updated_at = now()`);
  return t.masked();
}

/** Profile fields: published when verified (contact details masked), otherwise staged. */
export async function saveProfile(tx: SystemTx, c: PortalCtx, f: CreatorProfileFields): Promise<{ published: boolean; masked: boolean }> {
  if (c.creatorId) {
    const [cur] = await tx.execute<{ bio: string | null; languages: string[]; city: string | null; country: string | null; niches: string[]; brand_safety: string[] }>(sql`
      select bio, languages, city, country, niches, brand_safety from creator.public_profiles pp
      where pp.creator_id = ${c.creatorId} and ${verifiedAuthor(sql.raw("pp.account_id"), sql.raw("pp.creator_id"))}`);
    const merged: CreatorProfileFields = {
      bio: f.bio !== undefined ? f.bio : (cur?.bio ?? null), languages: f.languages ?? cur?.languages ?? [], city: f.city !== undefined ? f.city : (cur?.city ?? null),
      country: f.country !== undefined ? f.country : (cur?.country ?? null), niches: f.niches ?? cur?.niches ?? [], brandSafety: f.brandSafety ?? cur?.brand_safety ?? [],
    };
    return { published: true, masked: await publishProfile(tx, c, merged) };
  }
  if (!c.draftClaimId) return { published: false, masked: false };
  const pairs: [DraftField, unknown][] = [["bio", f.bio], ["languages", f.languages], ["city", f.city], ["country", f.country], ["niches", f.niches], ["brand_safety", f.brandSafety]];
  for (const [field, value] of pairs) if (value !== undefined) await upsertDraft(tx, c.draftClaimId, field, value);
  return { published: false, masked: false };
}

export async function saveRates(tx: SystemTx, c: PortalCtx, tiers: CreatorRateTier[]): Promise<boolean> {
  if (c.creatorId) {
    const t = brandText(tx, c.userId, "creator_bio");
    const clean: CreatorRateTier[] = [];
    for (const r of tiers) {
      clean.push({ ...r, service: await t.one(r.service), amountLabel: r.amountLabel ? await t.one(r.amountLabel) : null, usageRights: await t.one(r.usageRights), terms: await t.one(r.terms) });
    }
    await tx.execute(sql`
      insert into creator.rate_cards (creator_id, account_id, tiers) values (${c.creatorId}, ${c.accountId}, ${JSON.stringify(clean)}::jsonb)
      on conflict (creator_id) do update set account_id = excluded.account_id, tiers = excluded.tiers, updated_at = now()`);
    return true;
  }
  if (c.draftClaimId) await upsertDraft(tx, c.draftClaimId, "rates", tiers);
  return false;
}

/** Self-reported audience numbers for one of the creator's accounts (a verified account only once published). */
export async function saveDemographics(tx: SystemTx, c: PortalCtx, profileId: string, breakdown: DemographicsBreakdown): Promise<boolean> {
  const p = c.profiles.find((x) => x.profileId === profileId);
  if (!p) return false;
  if (c.creatorId && p.verified) {
    if (!p.owner) return false;
    const t = brandText(tx, c.userId, "creator_bio");
    const labels = async (list: DemographicsBreakdown["countries"]) => { const out = []; for (const x of list) out.push({ ...x, label: await t.one(x.label) }); return out; };
    const shown: DemographicsBreakdown = { countries: await labels(breakdown.countries), cities: await labels(breakdown.cities), ages: await labels(breakdown.ages), gender: await labels(breakdown.gender) };
    // A changed breakdown goes back to self-reported (0158 demographics_guard), so a verified badge never covers new numbers.
    // A row left by an account that is no longer the profile's active verified owner (a marked impersonator) is replaced;
    // a current owner's row is never deleted or taken over (security reviews, 26 Dec).
    await tx.execute(sql`delete from creator.demographics d where d.profile_id = ${profileId} and d.account_id <> ${c.accountId}
      and not exists (select 1 from creator.claims k join creator.accounts a on a.id = k.account_id
        where k.profile_id = d.profile_id and k.account_id = d.account_id and a.status = 'active' and k.relationship = 'owner'
          and k.state in ('verified_anchor', 'auto_verified_via_anchor'))`);
    const written = await tx.execute(sql`
      insert into creator.demographics (profile_id, account_id, breakdown) values (${profileId}, ${c.accountId}, ${JSON.stringify(shown)}::jsonb)
      on conflict (profile_id) do update set breakdown = excluded.breakdown,
        status = case when creator.demographics.status = 'rejected' then 'self_reported' else creator.demographics.status end
      where creator.demographics.account_id = excluded.account_id returning profile_id`);
    return written.length > 0;
  }
  if (!c.draftClaimId) return false;
  const drafts = await openDrafts(tx, c.accountId);
  const list = ((drafts.get("demographics") as DemographicsDraft | undefined) ?? []).filter((d) => d.profileId !== profileId);
  await upsertDraft(tx, c.draftClaimId, "demographics", [...list, { profileId, breakdown }]);
  return false;
}

/** A screenshot from the platform's own analytics asks staff to confirm the numbers. */
export async function requestDemographicsCheck(tx: SystemTx, c: PortalCtx, profileId: string, key: string, contentType: string): Promise<void> {
  await tx.execute(sql`
    update creator.demographics set status = 'pending_verification', proof_storage_key = ${key}, proof_content_type = ${contentType},
      reviewed_by_staff_id = null, reviewed_at = null, review_note = null
    where profile_id = ${profileId} and account_id = ${c.accountId}`);
}

export async function savePortfolio(tx: SystemTx, c: PortalCtx, items: PortfolioInput[]): Promise<boolean> {
  if (c.creatorId) {
    await tx.execute(sql`delete from creator.portfolio_items where creator_id = ${c.creatorId} and kind = 'creator_added'`);
    const t = brandText(tx, c.userId, "portfolio");
    for (const i of items) {
      const [title, url, description] = [await t.one(i.title), await t.link(i.url), i.description ? await t.one(i.description) : ""];
      await tx.execute(sql`
        insert into creator.portfolio_items (creator_id, account_id, title, url, platform, description, position)
        values (${c.creatorId}, ${c.accountId}, ${title}, ${url}, ${i.platform}, ${description}, ${i.position})`);
    }
    return true;
  }
  if (c.draftClaimId) await upsertDraft(tx, c.draftClaimId, "portfolio", items);
  return false;
}

/** On verification: every open draft of the account is published to the anchor's creator, then marked published. */
export async function promoteDrafts(tx: SystemTx, c: PortalCtx): Promise<void> {
  if (!c.creatorId) return;
  const drafts = await openDrafts(tx, c.accountId);
  if (drafts.size === 0) return;
  const profileFields: CreatorProfileFields = {};
  if (drafts.has("bio")) profileFields.bio = drafts.get("bio") as string | null;
  if (drafts.has("languages")) profileFields.languages = drafts.get("languages") as string[];
  if (drafts.has("city")) profileFields.city = drafts.get("city") as string | null;
  if (drafts.has("country")) profileFields.country = drafts.get("country") as string | null;
  if (drafts.has("niches")) profileFields.niches = drafts.get("niches") as string[];
  if (drafts.has("brand_safety")) profileFields.brandSafety = drafts.get("brand_safety") as string[];
  if (Object.keys(profileFields).length > 0) await saveProfile(tx, c, profileFields);
  if (drafts.has("rates")) await saveRates(tx, c, drafts.get("rates") as CreatorRateTier[]);
  for (const d of (drafts.get("demographics") as DemographicsDraft | undefined) ?? []) await saveDemographics(tx, c, d.profileId, d.breakdown);
  if (drafts.has("portfolio")) await savePortfolio(tx, c, drafts.get("portfolio") as PortfolioInput[]);
  await tx.execute(sql`
    update creator.profile_drafts d set status = 'published', updated_at = now() from creator.claims k
    where k.id = d.claim_id and k.account_id = ${c.accountId} and d.status = 'draft'`);
}

/** What brands see on a creator's profile (published creator data only; private data never). */
export async function marketplaceFor(tx: SystemTx, creatorId: string): Promise<CreatorMarketplace> {
  // Only what an active account holding a verified owner claim published (a suspended impersonator's data never shows).
  const verified = await tx.execute<{ platform: "instagram" | "tiktok" | "youtube" | "facebook"; profile_id: string; handle: string; account_id: string }>(sql`
    select p.platform, p.id profile_id, p.handle, k.account_id from creator.claims k join gcp.creator_profiles p on p.id = k.profile_id
    join creator.accounts a on a.id = k.account_id
    where p.creator_id = ${creatorId} and k.relationship = 'owner' and k.state in ('verified_anchor', 'auto_verified_via_anchor')
      and a.status = 'active' and not p.pending_creator_verification`);
  if (verified.length === 0) return { claimed: false, verifiedPlatforms: [], creatorProvided: null, demographics: [], portfolio: [], rateCard: [], reviews: [] };
  const owners = [...new Set(verified.map((v) => v.account_id))];
  const [pub] = await tx.execute<{ bio: string | null; languages: string[]; city: string | null; country: string | null; niches: string[]; brand_safety: string[]; availability: "available" | "busy" | "paused" | null }>(sql`
    select pp.bio, pp.languages, pp.city, pp.country, pp.niches, pp.brand_safety, a.availability
    from creator.public_profiles pp join creator.accounts a on a.id = pp.account_id where pp.creator_id = ${creatorId} and pp.account_id in ${owners}`);
  const demo = await tx.execute<{ profile_id: string; status: "self_reported" | "verified"; breakdown: DemographicsBreakdown }>(sql`
    select profile_id, status, breakdown from creator.demographics
    where profile_id in ${verified.map((v) => v.profile_id)} and account_id in ${owners} and status in ('self_reported', 'verified')`);
  const items = await tx.execute<{ id: string; kind: "creator_added" | "mushin_order"; title: string; url: string | null; platform: string | null; description: string | null; position: number; created_at: string }>(sql`
    select id, kind, title, url, platform, description, position, created_at from creator.portfolio_items
    where creator_id = ${creatorId} and account_id in ${owners} order by position, created_at limit 30`);
  const [card] = await tx.execute<{ tiers: CreatorRateTier[] }>(sql`select tiers from creator.rate_cards where creator_id = ${creatorId} and account_id in ${owners}`);
  const byProfile = new Map(verified.map((v) => [v.profile_id, v]));
  const reviews = await revealedBrandReviews(tx, sql`select ${creatorId}::uuid`);
  return {
    claimed: true,
    verifiedPlatforms: [...new Set(verified.map((v) => v.platform))],
    creatorProvided: pub ? { bio: pub.bio, languages: pub.languages, city: pub.city, country: pub.country, niches: pub.niches, brandSafety: pub.brand_safety, availability: pub.availability } : null,
    demographics: demo.flatMap((d) => { const v = byProfile.get(d.profile_id); return v ? [{ platform: v.platform, handle: v.handle, status: d.status, breakdown: d.breakdown }] : []; }),
    portfolio: items.map((i) => ({ id: i.id, kind: i.kind, title: i.title, url: i.url, platform: (i.platform as "website" | null) ?? null, description: i.description ?? "", position: i.position, createdAt: new Date(i.created_at).toISOString() })),
    rateCard: card?.tiers ?? [],
    reviews,
  };
}

/**
 * Brands' reviews of these creators from completed MUSHIN deals, once revealed (double-blind, 0165: both sides reviewed
 * or the window passed); hidden ones never. The newest 20, with the count and average over all revealed ones.
 */
async function revealedBrandReviews(tx: SystemTx, creators: SQL) {
  const rows = await tx.execute<{ id: string; rating: number; comment: string; reply: string | null; created_at: string }>(sql`
    select r.id, r.rating, r.comment, r.reply, r.created_at from escrow.order_reviews r join escrow.orders o on o.id = r.order_id
    where o.creator_id in (${creators}) and r.reviewer_role = 'brand' and r.status <> 'hidden'
      and (r.revealed_at is not null or r.reveal_at <= now() or exists (select 1 from escrow.order_reviews x where x.order_id = r.order_id and x.reviewer_role = 'creator'))
    order by r.created_at desc limit 20`);
  return rows.map((r) => ({ id: r.id, rating: r.rating, text: r.comment, reply: r.reply, at: new Date(r.created_at).toISOString() }));
}

/** The creator's own revealed reviews, for every profile this account verifiably owns (a protected minor's never). */
export async function ownReviews(tx: SystemTx, accountId: string): Promise<CreatorOwnReviews> {
  const mine = sql`select distinct p.creator_id from creator.claims k join gcp.creator_profiles p on p.id = k.profile_id
    join gcp.creators c on c.id = p.creator_id
    where k.account_id = ${accountId} and k.relationship = 'owner' and k.state in ('verified_anchor', 'auto_verified_via_anchor')
      and not (c.is_minor and c.minor_override_by_staff_id is null)`;
  const reviews = await revealedBrandReviews(tx, mine);
  const [agg] = await tx.execute<{ n: number; avg: string | null }>(sql`
    select count(*)::int n, round(avg(r.rating), 1)::text avg from escrow.order_reviews r join escrow.orders o on o.id = r.order_id
    where o.creator_id in (${mine}) and r.reviewer_role = 'brand' and r.status <> 'hidden'
      and (r.revealed_at is not null or r.reveal_at <= now() or exists (select 1 from escrow.order_reviews x where x.order_id = r.order_id and x.reviewer_role = 'creator'))`);
  const count = agg?.n ?? 0;
  return { count, average: count > 0 && agg?.avg ? Number(agg.avg) : null, reviews };
}
