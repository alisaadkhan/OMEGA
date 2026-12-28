import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createLogger, decryptSecret } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import { MockPayments } from "@mushin/integrations";
import { createCustomerGuard } from "../../auth/customer-guard";
import { createCustomerTokenVerifier } from "../../auth/customer-token";
import { MemoryRateLimiter } from "../../rate-limit/memory";
import { buildTestApp } from "../../test-support/app";
import { createTestIssuer } from "../../test-support/keys";
import { createBillingService, MemoryAccessCache } from "../billing/index";
import { createEraser } from "../creators";
import { addCreator, addIndexedCreator, TEST_KEY } from "../creators/test-fixtures";
import { createIdentityModule } from "../identity/index";
import { createPlatformModule } from "../platform/index";
import { createStaffModule, createStaffTokens, type StaffRole } from "../staff/index";
import { staffToken } from "../staff/test-fixtures";
import { createStaffOpsModule } from "./index";

const db = createTestDatabase();
const logger = createLogger({ level: "silent" });
beforeEach(resetTables);
afterAll(() => db.close());

async function setup() {
  const payments = new MockPayments({ webhookSecret: "h".repeat(40), publicApiUrl: "http://api.test", deliver: async () => {} });
  const billing = createBillingService({ db, payments, cache: new MemoryAccessCache(), logger });
  const identity = createIdentityModule({ db, autoTrial: billing.startTrial });
  const platform = createPlatformModule({ db, ttlHours: 24 });
  const big = { limit: 1000, windowSeconds: 60 };
  const limiter = new MemoryRateLimiter({ ip: big, user: big, auth: big, ai: big, lookup: big, jobs: big, workspaceJobs: big, callback: big, claim: { limit: 1000, windowSeconds: 3600 }, verify: { limit: 1000, windowSeconds: 3600 } });
  const tokens = createStaffTokens("s".repeat(48));
  const staff = createStaffModule({ db, tokens, encryptionKey: TEST_KEY });
  const iss = await createTestIssuer();
  const reindexed: string[] = [];
  const removed: string[] = [];
  const app = await buildTestApp({
    guards: { customer: createCustomerGuard({ verify: createCustomerTokenVerifier(iss), resolveTenant: identity.resolveTenant, limiter }), idempotent: platform.requireIdempotencyKey },
    modules: [
      platform.module,
      identity.module,
      staff.module,
      createStaffOpsModule({
        db,
        billing,
        requireStaff: staff.requireStaff,
        createStaffAccount: staff.createStaffAccount,
        creators: { encryptionKey: TEST_KEY, reindex: async (ids) => void reindexed.push(...ids), remove: async (id) => void removed.push(id) },
      }),
    ],
  });
  const as = async (role: StaffRole) => {
    const acct = await staff.createStaffAccount({ email: `${role}-${randomUUID().slice(0, 6)}@mushin.pk`, name: role, role });
    return { authorization: `Bearer ${await staffToken(tokens, acct.id, role)}` };
  };
  const customer = async () => {
    const h = { authorization: `Bearer ${await iss.sign({ sub: randomUUID(), email: `c-${randomUUID().slice(0, 6)}@brand.pk`, fullName: "Brand" })}` };
    return (await app.inject({ method: "GET", url: "/v1/me", headers: h })).json() as { workspace: { id: string }; user: { id: string } };
  };
  return { app, as, customer, reindexed, removed };
}

describe("staff creator editor (owner, 22 Nov)", () => {
  it("lists every creator with open customer reports first, edits, hides and unhides with reasons, re-projects search and audits each change", async () => {
    const { app, as, customer, reindexed } = await setup();
    const reported = await addCreator(db, { displayName: "Reported Shop", profiles: [{ followers: 20_000, bio: "Shop" }] });
    const big = await addCreator(db, { displayName: "Big Creator", profiles: [{ followers: 900_000, bio: "Food in Lahore" }] });
    const me = await customer();
    await ownerQuery(`insert into wp.creator_profile_reviews (workspace_id, submitted_by, creator_id, source_mode, verdict, reason) values ('${me.workspace.id}', '${me.user.id}', '${reported}', 'db_search', 'invalid', 'not_individual_creator')`);
    const [admin, support] = [await as("admin"), await as("support")];

    const list = (await app.inject({ method: "GET", url: "/admin/v1/catalogue/all?filter=all", headers: support })).json() as { items: { id: string; reports: number; reportReasons: string[] }[]; counts: { all: number; reported: number } };
    expect(list.items.map((i) => i.id)).toEqual([reported, big]);
    expect(list.items[0]).toMatchObject({ reports: 1, reportReasons: ["not_individual_creator"] });
    expect(list.counts).toMatchObject({ all: 2, reported: 1 });

    const edit = { displayName: "Big Creator Official", city: "Lahore", nicheMain: "Food", accountType: "INDIVIDUAL_CREATOR", reason: "Checked the profile and bio by hand" };
    // Owner, 30 Nov: Support edits creators too (Creator Checks); erasing stays Admin/CEO (checked below).
    expect((await app.inject({ method: "PATCH", url: `/admin/v1/catalogue/creators/${big}`, headers: admin, payload: { ...edit, reason: "short" } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PATCH", url: `/admin/v1/catalogue/creators/${big}`, headers: admin, payload: edit })).statusCode).toBe(200);
    const [row] = await ownerQuery<{ display_name: string; city: string; niche_main: string; niches: string[]; account_type: string }>(`select display_name, city, niche_main, niches, account_type from gcp.creators where id = '${big}'`);
    expect(row).toMatchObject({ display_name: "Big Creator Official", city: "Lahore", niche_main: "Food", niches: ["Food"], account_type: "INDIVIDUAL_CREATOR" });

    const why = { reason: "A shop account, not a creator" };
    expect((await app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${reported}/hide`, headers: admin, payload: why })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${reported}/hide`, headers: admin, payload: why })).statusCode).toBe(409);
    const hidden = (await app.inject({ method: "GET", url: "/admin/v1/catalogue/all?filter=hidden", headers: admin })).json() as { items: { id: string; status: string; hiddenReason: string }[] };
    expect(hidden.items).toEqual([expect.objectContaining({ id: reported, status: "hidden", hiddenReason: why.reason })]);
    expect((await app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${reported}/unhide`, headers: admin, payload: { reason: "Owner asked to show it again" } })).statusCode).toBe(200);

    expect(reindexed).toEqual([big, reported, reported]);
    const audit = await ownerQuery<{ action: string }>(`select action from staff.audit_log order by created_at`);
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["catalogue.creator_edited", "catalogue.creator_hidden", "catalogue.creator_unhidden"]));
    expect((await app.inject({ method: "PATCH", url: `/admin/v1/catalogue/creators/${randomUUID()}`, headers: admin, payload: edit })).statusCode).toBe(404);
  });

  it("removal is an Admin decision with a reason; Support cannot remove", async () => {
    const { app, as, removed } = await setup();
    const id = await addCreator(db, { displayName: "To Remove", profiles: [{ followers: 30_000, bio: "x" }] });
    const why = { reason: "Creator asked us by email to be removed" };
    expect((await app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${id}/remove`, headers: await as("support"), payload: why })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${id}/remove`, headers: await as("admin"), payload: why })).statusCode).toBe(200);
    expect(removed).toEqual([id]);
  });

  it("Add Other Socials normalizes URLs and handles, records provenance, reserves ownership, and queues one targeted enrichment", async () => {
    const { app, as } = await setup();
    const admin = await as("admin");
    const creator = await addCreator(db, { displayName: "Social Link Owner", profiles: [{ platform: "instagram", handle: "owner_ig" }] });
    const add = (profileUrl: string, platform?: string) => app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${creator}/social-links`, headers: admin, payload: { sourceUrl: "https://instagram.com/owner_ig", profileUrl, ...(platform ? { platform } : {}), reason: "Public cross-link reviewed by staff" } });

    expect((await add("@owner_tt", "tiktok")).statusCode).toBe(200);
    const rows = await ownerQuery<{ platform: string; handle: string; canonical_url: string }>(`select platform, handle, canonical_url from gcp.creator_profiles where creator_id = '${creator}' and platform = 'tiktok'`);
    expect(rows).toEqual([{ platform: "tiktok", handle: "owner_tt", canonical_url: "https://tiktok.com/@owner_tt" }]);
    expect(await ownerQuery(`select 1 from gcp.creator_links where creator_id = '${creator}' and url = 'https://tiktok.com/@owner_tt' and source = 'manual_staff_link'`)).toHaveLength(1);
    expect(await ownerQuery(`select 1 from platform.outbox where aggregate_id = '${creator}' and event_type = 'creator.manual_social_enrichment_requested' and payload->>'canonicalUrl' = 'https://tiktok.com/@owner_tt'`)).toHaveLength(1);

    const other = await addCreator(db, { displayName: "Different Owner", primaryPlatform: "youtube", profiles: [{ platform: "youtube", handle: "other_channel" }] });
    expect((await app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${creator}/social-links`, headers: admin, payload: { sourceUrl: "https://instagram.com/owner_ig", profileUrl: "https://youtube.com/@other_channel", reason: "Public cross-link reviewed by staff" } })).statusCode).toBe(409);
    expect(await ownerQuery(`select 1 from platform.outbox where aggregate_id = '${creator}' and event_type = 'creator.manual_social_enrichment_requested' and payload->>'canonicalUrl' = 'https://youtube.com/@other_channel'`)).toHaveLength(0);
    expect(await ownerQuery(`select 1 from gcp.creator_profiles where creator_id = '${other}' and canonical_url = 'https://youtube.com/@other_channel'`)).toHaveLength(1);
  });

  // Scope C.3 / C.5 (28 Dec): Facebook in Creator Checks. MUSHIN never collects Facebook data, so nothing is queued.
  it("Add Other Socials records a Facebook page as staff-added with no collection job; the list filters by Facebook and shows Claimed", async () => {
    const { app, as } = await setup();
    const admin = await as("admin");
    const creator = await addCreator(db, { displayName: "Facebook Page Owner", profiles: [{ platform: "instagram", handle: "fb_owner_ig" }] });
    const add = (profileUrl: string, platform?: string) => app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${creator}/social-links`, headers: admin,
      payload: { sourceUrl: "https://instagram.com/fb_owner_ig", profileUrl, ...(platform ? { platform } : {}), reason: "The Instagram bio links to this Facebook page." } });

    expect((await add("https://www.facebook.com/profile.php?id=100012345")).statusCode).toBe(200);
    expect((await add("fbownerpage", "facebook")).statusCode).toBe(200);
    const rows = await ownerQuery<{ handle: string; canonical_url: string; added_via: string; canonical_platform_id: string | null }>(
      `select handle, canonical_url, added_via, canonical_platform_id from gcp.creator_profiles where creator_id = '${creator}' and platform = 'facebook' order by canonical_url`);
    expect(rows).toEqual([
      { handle: "fbownerpage", canonical_url: "https://facebook.com/fbownerpage", added_via: "staff", canonical_platform_id: null },
      { handle: "100012345", canonical_url: "https://facebook.com/profile.php?id=100012345", added_via: "staff", canonical_platform_id: "100012345" },
    ]);
    expect(await ownerQuery(`select 1 from platform.outbox where aggregate_id = '${creator}' and event_type = 'creator.manual_social_enrichment_requested'`)).toHaveLength(0);

    // A link on the do-not-re-add list (a removal request or a ban) is refused on every platform and nothing is written.
    const suppressed = async (url: string, platform: string) => ownerQuery(
      `insert into gcp.creator_suppressions (url_hash, platform) values ('${createHash("sha256").update(url).digest("hex")}', '${platform}')`);
    await suppressed("https://facebook.com/removedpage", "facebook");
    await suppressed("https://tiktok.com/@removed_tt", "tiktok");
    for (const url of ["https://www.facebook.com/removedpage", "https://www.tiktok.com/@removed_tt"]) {
      const refused = await add(url);
      expect([refused.statusCode, refused.json().error?.code]).toEqual([409, "CONFLICT"]);
    }
    expect(await ownerQuery(`select 1 from gcp.creator_profiles where canonical_url in ('https://facebook.com/removedpage', 'https://tiktok.com/@removed_tt')
      union all select 1 from gcp.creator_links where url in ('https://facebook.com/removedpage', 'https://tiktok.com/@removed_tt')`)).toHaveLength(0);
    expect(await ownerQuery(`select 1 from platform.outbox where aggregate_id = '${creator}' and event_type = 'creator.manual_social_enrichment_requested'`)).toHaveLength(0);

    // SEC-011 (0163): john.smith55, johnsmith55 and John.Smith.55 are one page: one profile, one link, other creators refused.
    expect((await add("https://facebook.com/john.smith55")).statusCode).toBe(200);
    expect((await add("https://m.facebook.com/JohnSmith55/?ref=bookmarks")).statusCode).toBe(200);
    expect(await ownerQuery(`select canonical_url from gcp.creator_profiles where platform = 'facebook' and gcp.profile_match_key(canonical_url) = 'https://facebook.com/johnsmith55'
      union all select url from gcp.creator_links where platform = 'facebook' and gcp.profile_match_key(url) = 'https://facebook.com/johnsmith55'`))
      .toEqual([{ canonical_url: "https://facebook.com/john.smith55" }, { canonical_url: "https://facebook.com/john.smith55" }]);
    const rival = await addCreator(db, { displayName: "Rival", profiles: [{ platform: "instagram", handle: "rival_ig" }] });
    const steal = await app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${rival}/social-links`, headers: admin,
      payload: { sourceUrl: "https://instagram.com/rival_ig", profileUrl: "https://www.facebook.com/John.Smith.55", reason: "Claims to be the same page." } });
    expect([steal.statusCode, steal.json().error?.code]).toEqual([409, "CONFLICT"]);
    // The database refuses a second spelling too, whoever writes it.
    await expect(ownerQuery(`insert into gcp.creator_profiles (creator_id, platform, handle, canonical_url, added_via)
      values ('${rival}', 'facebook', 'john.smith.55', 'https://facebook.com/john.smith.55', 'staff')`)).rejects.toThrow(/creator_profiles_facebook_key/);
    // A removal of one spelling blocks the others (the list is hashed by key).
    await suppressed("https://facebook.com/janedoe99", "facebook");
    for (const url of ["https://facebook.com/jane.doe.99", "https://www.facebook.com/Jane.Doe99"]) expect((await add(url)).statusCode).toBe(409);

    const list = async (q: string) => (await app.inject({ method: "GET", url: `/admin/v1/catalogue/all?filter=all${q}`, headers: admin })).json() as { items: { id: string; claimed: boolean }[] };
    const other = await addCreator(db, { displayName: "Instagram Only" });
    expect((await list("&platform=facebook")).items.map((c) => c.id)).toEqual([creator]);
    expect((await list("")).items.map((c) => c.id)).toEqual(expect.arrayContaining([creator, other]));
    expect((await list(`&id=${creator}`)).items[0]?.claimed).toBe(false);

    // Claimed only after a verified owner claim (the same rule as the brand badge).
    const { userId } = await createTestWorkspace();
    const [acct] = await ownerQuery<{ id: string }>(`insert into creator.accounts (user_id) values ('${userId}') returning id`);
    const [claim] = await ownerQuery<{ id: string }>(`insert into creator.claims (account_id, profile_id) select '${acct?.id ?? ""}', id from gcp.creator_profiles where creator_id = '${creator}' and platform = 'instagram' returning id`);
    expect((await list(`&id=${creator}`)).items[0]?.claimed).toBe(false);
    await ownerQuery(`insert into creator.verification_proofs (claim_id, method) values ('${claim?.id ?? ""}', 'tier3c_bio_code')`);
    await ownerQuery(`update creator.claims set state = 'verified_anchor', method = 'tier3c_bio_code' where id = '${claim?.id ?? ""}'`);
    expect((await list(`&id=${creator}`)).items[0]?.claimed).toBe(true);
  });

  it("Trash hides a creator, Restore brings it back, Ban blocks its links, and the daily purge erases only what is older than 45 days", async () => {
    const { app, as } = await setup();
    const admin = await as("admin");
    const kept = await addCreator(db, { displayName: "Trash Then Restore" });
    const trashed = await addCreator(db, { displayName: "Old Trash" });
    const banned = await addCreator(db, { displayName: "Banned Page" });
    const why = { reason: "Under 10k followers, does not qualify" };
    const post = (id: string, path: string, payload: object, headers = admin) => app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${id}/${path}`, headers, payload });

    for (const id of [kept, trashed]) expect((await post(id, "trash", why)).statusCode).toBe(200);
    expect((await post(banned, "trash", { ...why, ban: true })).statusCode).toBe(200);
    expect((await post(kept, "trash", why)).statusCode).toBe(404);

    const list = (await app.inject({ method: "GET", url: "/admin/v1/catalogue/all?filter=trash", headers: admin })).json() as { items: { displayName: string; trashBanned: boolean; trashedAt: string | null }[]; counts: { all: number; trash: number } };
    expect(list.counts).toMatchObject({ trash: 3, all: 0 });
    expect(list.items.find((c) => c.displayName === "Banned Page")).toMatchObject({ trashBanned: true, trashedAt: expect.any(String) });

    const hashes = async (id: string) => (await ownerQuery<{ n: number }>(`select count(*)::int n from gcp.creator_suppressions s join gcp.creator_profiles p on s.url_hash = encode(sha256(convert_to(lower(trim(p.canonical_url)), 'UTF8')), 'hex') where p.creator_id = '${id}'`))[0]?.n;
    expect(await hashes(banned)).toBe(1);
    expect(await hashes(kept)).toBe(0);

    expect((await post(kept, "restore", why)).statusCode).toBe(200);
    expect((await ownerQuery<{ status: string }>(`select status from gcp.creators where id = '${kept}'`))[0]?.status).toBe("active");

    // 46 days later: the purge erases both trashed creators; only the banned one stays on the do-not-re-add list.
    await ownerQuery(`update gcp.creators set trashed_at = now() - interval '46 days' where id = '${trashed}'`);
    await ownerQuery(`update gcp.creators set trashed_at = now() - interval '46 days' where id = '${banned}'`);
    const bannedUrl = (await ownerQuery<{ u: string }>(`select canonical_url u from gcp.creator_profiles where creator_id = '${banned}'`))[0]?.u;
    const trashedUrl = (await ownerQuery<{ u: string }>(`select canonical_url u from gcp.creator_profiles where creator_id = '${trashed}'`))[0]?.u;
    const erased = await createEraser({ db, storage: null, logger }).purgeTrashed();
    expect(erased.sort()).toEqual([trashed, banned].sort());
    expect((await ownerQuery<{ status: string }>(`select status from gcp.creators where id in ('${trashed}', '${banned}')`)).map((r) => r.status)).toEqual(["erased", "erased"]);
    const sup = async (u: string | undefined) => (await ownerQuery<{ n: number }>(`select count(*)::int n from gcp.creator_suppressions where url_hash = encode(sha256(convert_to(lower(trim('${u}')), 'UTF8')), 'hex')`))[0]?.n;
    expect(await sup(bannedUrl)).toBe(1);
    expect(await sup(trashedUrl)).toBe(0);
    expect(await createEraser({ db, storage: null, logger }).purgeTrashed()).toEqual([]);

    const audit = await ownerQuery<{ action: string }>(`select action from staff.audit_log`);
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["catalogue.creator_trashed", "catalogue.creator_banned", "catalogue.creator_restored"]));
  });

  it("a ban blocks every spelling of a page and is lifted only by the CEO, logged as a ban lift (owner, 28 Dec)", async () => {
    const { app, as } = await setup();
    const [admin, ceo] = [await as("admin"), await as("super_admin")];
    const banned = await addCreator(db, { displayName: "Banned Fb", profiles: [{ platform: "instagram", handle: "banned_fb_ig" }] });
    await ownerQuery(`insert into gcp.creator_profiles (creator_id, platform, handle, canonical_url, added_via) values ('${banned}', 'facebook', 'ban.me.55', 'https://facebook.com/ban.me.55', 'staff')`);
    const post = (id: string, path: string, headers: Record<string, string>, payload: object = { reason: "Fake engagement, confirmed by staff" }) =>
      app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${id}/${path}`, headers, payload });
    expect((await post(banned, "trash", admin, { reason: "Fake engagement, confirmed by staff", ban: true })).statusCode).toBe(200);
    const other = await addCreator(db, { displayName: "Other", profiles: [{ platform: "instagram", handle: "other_fb_ig" }] });
    const addTo = (url: string) => app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${other}/social-links`, headers: admin,
      payload: { sourceUrl: "https://instagram.com/other_fb_ig", profileUrl: url, reason: "Bio links to it." } });
    for (const url of ["https://facebook.com/banme55", "https://www.facebook.com/Ban.Me.55"]) expect((await addTo(url)).statusCode).toBe(409);

    const refused = await post(banned, "restore", admin);
    expect([refused.statusCode, refused.json().error?.code]).toEqual([403, "FORBIDDEN"]);
    expect((await ownerQuery<{ status: string }>(`select status from gcp.creators where id = '${banned}'`))[0]?.status).toBe("trashed");
    expect((await post(banned, "restore", ceo)).statusCode).toBe(200);
    expect(await ownerQuery(`select count(*)::int n from gcp.creator_suppressions where banned_creator_id = '${banned}'`)).toEqual([{ n: 0 }]);
    const audit = await ownerQuery<{ action: string; metadata: { linksLifted?: number } }>(`select action, metadata from staff.audit_log where action like 'catalogue.creator_%' order by created_at`);
    expect(audit.map((a) => a.action)).toEqual(["catalogue.creator_banned", "catalogue.creator_ban_lifted"]);
    expect(audit[1]?.metadata.linksLifted).toBe(2);

    // The gate reads the ban entries, not only the flag: with the flag cleared by hand, an Admin still cannot lift it.
    expect((await post(banned, "trash", admin, { reason: "Fake engagement, confirmed by staff", ban: true })).statusCode).toBe(200);
    await ownerQuery(`update gcp.creators set trash_banned = false where id = '${banned}'`);
    expect((await post(banned, "restore", admin)).statusCode).toBe(403);
    expect(await ownerQuery(`select count(*)::int n from gcp.creator_suppressions where banned_creator_id = '${banned}'`)).toEqual([{ n: 2 }]);
  });

  it("a ban on a link already listed for a removal is recorded too, and lifting it leaves the removal (0163)", async () => {
    const { app, as } = await setup();
    const [admin, ceo] = [await as("admin"), await as("super_admin")];
    const creator = await addCreator(db, { displayName: "Relisted", profiles: [{ platform: "instagram", handle: "relisted_ig" }] });
    const [req] = await ownerQuery<{ id: string }>(`insert into gcp.removal_requests (urls, status) values ('{https://instagram.com/relisted_ig}', 'processed') returning id`);
    await ownerQuery(`insert into gcp.creator_suppressions (url_hash, platform, removal_request_id) values (gcp.suppression_hash('https://instagram.com/relisted_ig'), 'instagram', '${req?.id ?? ""}')`);
    const post = (path: string, headers: Record<string, string>, payload: object) => app.inject({ method: "POST", url: `/admin/v1/catalogue/creators/${creator}/${path}`, headers, payload });
    expect((await post("trash", admin, { reason: "Fake engagement, confirmed by staff", ban: true })).statusCode).toBe(200);
    const row = async () => ownerQuery(`select removal_request_id is not null removal, banned_creator_id is not null ban from gcp.creator_suppressions where url_hash = gcp.suppression_hash('https://instagram.com/relisted_ig')`);
    expect(await row()).toEqual([{ removal: true, ban: true }]);
    expect((await post("restore", ceo, { reason: "Ban was a mistake" })).statusCode).toBe(200);
    expect(await row()).toEqual([{ removal: true, ban: false }]);
  });

  it("sub-pages: each active creator is on exactly one of Qualifies, Not reachable and Doesn't qualify", async () => {
    const { app, as } = await setup();
    const support = await as("support");
    await addIndexedCreator(db, { displayName: "Qualifies With Email" });
    await addIndexedCreator(db, { displayName: "Qualifies No Contact", contacts: [] });
    await addIndexedCreator(db, { displayName: "Too Small", profiles: [{ followers: 2_000 }] });
    const page = async (filter: string) => ((await app.inject({ method: "GET", url: `/admin/v1/catalogue/all?filter=${filter}`, headers: support })).json() as { items: { displayName: string }[]; counts: Record<string, number> });
    const def = await page("qualified");
    expect(def.items.map((i) => i.displayName)).toEqual(["Qualifies With Email"]);
    expect((await page("unreachable")).items.map((i) => i.displayName)).toEqual(["Qualifies No Contact"]);
    expect((await page("unqualified")).items.map((i) => i.displayName)).toEqual(["Too Small"]);
    expect(def.counts).toMatchObject({ qualified: 1, unreachable: 1, unqualified: 1, all: 3 });
    // In search (owner, 1 Dec): every searchable creator, reachable or not, narrowed by platform.
    expect((await page("in_search")).items.map((i) => i.displayName).sort()).toEqual(["Qualifies With Email", "Too Small"]);
    expect((await page("in_search&platform=youtube")).items).toEqual([]);
    expect((await app.inject({ method: "GET", url: "/admin/v1/catalogue/all?filter=in_search&platform=myspace", headers: support })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/admin/v1/catalogue/all", headers: support })).json().items.map((i: { displayName: string }) => i.displayName)).toEqual(["Qualifies With Email"]);
  });

  it("search-incomplete queue groups each shared search-gate failure and filters by platform and niche", async () => {
    const { app, as } = await setup();
    const support = await as("support");
    await addIndexedCreator(db, { displayName: "Needs Email", contacts: [], primaryPlatform: "youtube", profiles: [{ platform: "youtube" }] });
    const noNiche = await addIndexedCreator(db, { displayName: "Needs Niche" });
    const noLocation = await addIndexedCreator(db, { displayName: "Needs Location" });
    await addIndexedCreator(db, { displayName: "Needs Metrics", profiles: [{ followers: 0 }] });
    const unverified = await addIndexedCreator(db, { displayName: "Needs Verification" });
    const inactiveMetrics = await addIndexedCreator(db, { displayName: "Inactive Missing Metrics", profiles: [{ followers: 0 }] });
    await ownerQuery(`update gcp.creators set niche_main = null, niches = '{}' where id = '${noNiche}'`);
    await ownerQuery(`update gcp.creators set country = null, country_source = null, confirmed_country = null where id = '${noLocation}'`);
    await ownerQuery(`update gcp.creator_profiles set country = null, country_source = null, country_status = 'unknown' where creator_id = '${noLocation}'`);
    await ownerQuery(`update gcp.creators set account_type = null, account_type_confidence = null where id = '${unverified}'`);
    await ownerQuery(`update gcp.creators set status='hidden' where id='${inactiveMetrics}'`);

    const get = async (qs: string) => app.inject({ method: "GET", url: `/admin/v1/catalogue/all?${qs}`, headers: support });
    const page = (await get("filter=search_incomplete")).json() as { items: { displayName: string }[]; total: number; problems: Record<string, number>; counts: Record<string, number> };
    expect(page.items.map((i) => i.displayName).sort()).toEqual(["Needs Email", "Needs Location", "Needs Metrics", "Needs Niche", "Needs Verification"].sort());
    expect(page).toMatchObject({ total: 5, problems: { search_missing_email: 1, search_missing_niche: 1, search_missing_location: 1, search_missing_metrics: 1, search_unverified_creator: 1 } });
    expect(page.counts).toMatchObject({ search_incomplete: 5, search_missing_email: 1, search_missing_niche: 1, search_missing_location: 1, search_missing_metrics: 1, search_unverified_creator: 1 });
    const hiddenMetrics = (await get("filter=search_missing_metrics")).json() as { total: number; items: { displayName: string }[] };
    expect(hiddenMetrics).toMatchObject({ total: 1, items: [{ displayName: "Needs Metrics" }] });
    const narrowed = (await get("filter=search_incomplete&platform=youtube&niche=Bridal")).json() as { items: { displayName: string }[]; total: number };
    expect(narrowed).toMatchObject({ total: 1, items: [{ displayName: "Needs Email" }] });
  });

  it("counts Needs review as unique creators while search-failure pills remain independently filterable", async () => {
    const { app, as } = await setup();
    const support = await as("support");
    const review = await addCreator(db, { displayName: "Multiple Review Reasons" });
    await ownerQuery(`update gcp.creators set is_minor=true, organisation_category='brand', assessment_status='pending' where id='${review}'`);
    const result = await app.inject({ method: "GET", url: "/admin/v1/catalogue/all?filter=needs_review", headers: support });
    const page = result.json() as { total: number; items: { id: string }[]; counts: Record<string, number> };
    expect(page).toMatchObject({ total: 1, items: [{ id: review }], counts: { needs_review: 1 } });
  });

  it("fewer tabs (owner, 7 Dec): Follower count holds creators too small or with unknown counts; No niche holds active creators without one", async () => {
    const { app, as } = await setup();
    const support = await as("support");
    await addIndexedCreator(db, { displayName: "Fine" });
    await addIndexedCreator(db, { displayName: "Too Small", profiles: [{ followers: 2_000 }] });
    const noNiche = await addIndexedCreator(db, { displayName: "No Niche" });
    await ownerQuery(`update gcp.creators set niche_main = case when id = '${noNiche}' then null else 'Food' end`);
    const page = async (filter: string) => ((await app.inject({ method: "GET", url: `/admin/v1/catalogue/all?filter=${filter}`, headers: support })).json() as { items: { displayName: string }[]; counts: Record<string, number> });
    const followers = await page("followers");
    expect(followers.items.map((i) => i.displayName)).toEqual(["Too Small"]);
    expect((await page("no_niche")).items.map((i) => i.displayName)).toEqual(["No Niche"]);
    expect(followers.counts).toMatchObject({ followers: 1, no_niche: 1 });
  });

  it("problem categories (owner, 25 Nov): Doesn't qualify is counted per problem and narrows to one problem at a time", async () => {
    const { app, as } = await setup();
    const support = await as("support");
    await addIndexedCreator(db, { displayName: "Qualifies With Email" });
    await addIndexedCreator(db, { displayName: "Too Small", profiles: [{ followers: 2_000 }] });
    await addIndexedCreator(db, { displayName: "Country Unproven", country: null, confirmedCountry: null, city: null, profiles: [{ bio: "Makeup artist" }] });
    const get = async (qs: string) => app.inject({ method: "GET", url: `/admin/v1/catalogue/all?${qs}`, headers: support });
    const all = (await get("filter=unqualified")).json() as { problems: Record<string, number> };
    expect(all.problems).toMatchObject({ below_follower_minimum: 1 });
    const one = (await get("filter=unqualified&problem=below_follower_minimum")).json() as { items: { displayName: string }[]; total: number };
    expect([one.items.map((i) => i.displayName), one.total]).toEqual([["Too Small"], 1]);
    expect(((await get("filter=unqualified&problem=country_unknown")).json() as { total: number }).total).toBe(1);
    expect((await get("filter=unqualified&problem=x' or 1=1--")).statusCode).toBe(400);
    // One creator by id, whatever page it is on (Reported Profiles' link, owner 29 Nov).
    const [small] = await ownerQuery<{ id: string }>(`select id from gcp.creators where display_name = 'Too Small'`);
    expect(((await get(`filter=qualified&id=${small?.id}`)).json() as { items: { displayName: string }[] }).items.map((i) => i.displayName)).toEqual(["Too Small"]);
    // Never a creator that asked to be removed (security review): only what staff see on the pages.
    await ownerQuery(`update gcp.creators set status = 'removal_requested' where id = '${small?.id}'`);
    expect(((await get(`filter=qualified&id=${small?.id}`)).json() as { items: unknown[] }).items).toEqual([]);
    // Only location unproven (owner, 25 Nov): every rule met except proof of Pakistan; a too-small creator is not here.
    expect(all.problems).toMatchObject({ location_only: 1 });
    expect(((await get("filter=unqualified&problem=location_only")).json() as { items: { displayName: string }[] }).items.map((i) => i.displayName)).toEqual(["Country Unproven"]);
  });

  it("contacts (owner, 29 Nov): a customer's 'wrong contact' lands in its list; staff mark it wrong or add a checked one, which closes the report", async () => {
    const { app, as, customer, reindexed } = await setup();
    const [admin, support] = [await as("admin"), await as("support")];
    const id = await addIndexedCreator(db, { displayName: "Wrong Email Creator" });
    const me = await customer();
    await ownerQuery(`insert into wp.contact_feedback (workspace_id, creator_id, correct, created_by) values ('${me.workspace.id}', '${id}', false, '${me.user.id}')`);
    type Row = { id: string; contactReportedWrong: boolean; contacts: { id: string; kind: string; masked: string; status: string; source: string }[] };
    const page = async () => (await app.inject({ method: "GET", url: "/admin/v1/catalogue/all?filter=wrong_contact", headers: support })).json() as { items: Row[]; counts: { wrong_contact: number } };
    const before = await page();
    expect(before.counts.wrong_contact).toBe(1);
    expect(before.items[0]).toMatchObject({ id, contactReportedWrong: true, contacts: [expect.objectContaining({ kind: "email", status: "unverified" })] });
    expect(JSON.stringify(before.items[0]?.contacts)).not.toContain("fixture.pk"); // masked only
    const old = before.items[0]?.contacts[0]?.id as string;

    const why = "Emailed the creator, address bounced";
    const url = `/admin/v1/catalogue/creators/${id}/contacts`;
    expect((await app.inject({ method: "PATCH", url: `${url}/${randomUUID()}`, headers: admin, payload: { status: "invalid", reason: why } })).statusCode).toBe(404);
    expect((await app.inject({ method: "PATCH", url: `${url}/${old}`, headers: admin, payload: { status: "invalid", reason: why } })).statusCode).toBe(200);
    expect((await page()).counts.wrong_contact).toBe(0);
    expect((await ownerQuery<{ r: boolean }>(`select resolved_at is not null r from wp.contact_feedback where creator_id = '${id}'`))[0]?.r).toBe(true);

    expect((await app.inject({ method: "POST", url, headers: admin, payload: { kind: "email", value: "not an email", reason: why } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url, headers: admin, payload: { kind: "phone", value: "12345", reason: why } })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url, headers: admin, payload: { kind: "email", value: " Hira@Studio.pk ", verified: true, reason: "Creator confirmed by phone call" } })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url, headers: admin, payload: { kind: "phone", value: "0300 1234567", reason: "Number from the creator's website" } })).statusCode).toBe(200);
    const rows = await ownerQuery<{ kind: string; value_encrypted: string; masked: string; status: string; trust: string; source: string }>(
      `select kind, value_encrypted, masked, status, trust, source from gcp.creator_contacts where creator_id = '${id}' and source = 'staff' order by kind`);
    expect(rows.map((r) => [r.kind, decryptSecret(r.value_encrypted, TEST_KEY), r.status, r.trust])).toEqual([["email", "hira@studio.pk", "verified", "verified"], ["phone", "+923001234567", "unverified", "likely"]]);
    expect(rows[0]?.masked).toBe("h***@s***.pk");
    // A later report on the creator is closed when staff confirm a contact as right.
    await ownerQuery(`update wp.contact_feedback set resolved_at = null where creator_id = '${id}'`);
    const phone = (await page()).items[0]?.contacts.find((c) => c.kind === "phone")?.id as string;
    expect((await app.inject({ method: "PATCH", url: `${url}/${phone}`, headers: admin, payload: { status: "verified", reason: "Creator answered on this number" } })).statusCode).toBe(200);
    expect((await page()).counts.wrong_contact).toBe(0);
    expect(reindexed.filter((x) => x === id)).toHaveLength(4);
    const audit = await ownerQuery<{ action: string }>(`select action from staff.audit_log`);
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["catalogue.contact_marked_wrong", "catalogue.contact_added", "catalogue.contact_verified"]));
  });
});
