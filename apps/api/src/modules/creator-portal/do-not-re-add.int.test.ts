import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@mushin/core";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import type { ObjectStorage } from "@mushin/integrations";
import { MemoryRateLimiter } from "../../rate-limit/memory";
import { buildTestApp } from "../../test-support/app";
import { urlHash } from "../creators/index";
import { createIdentityModule } from "../identity/index";
import { addCreator, TEST_KEY } from "../creators/test-fixtures";
import { createStaffModule, createStaffTokens } from "../staff/index";
import { staffToken } from "../staff/test-fixtures";
import { sha256Hex } from "./claim-state";
import { createClaimCore, createClaimService, type ClaimDeps, type Identity } from "./claims";
import { createCreatorPortalModule } from "./index";
import * as repo from "./repository";
import { youtubeOAuth } from "./verification";

// The creator portal and the do-not-re-add list (owner decisions, 28 Dec; migration 0163): a ban blocks every account,
// a removal the person asked for blocks everyone but its verified owner, who must consent to be listed again.
const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

const big = { limit: 100_000, windowSeconds: 60 };
const buckets = { ip: big, user: big, auth: big, ai: big, lookup: big, jobs: big, workspaceJobs: big, callback: big, claim: big, verify: big };
const storage: ObjectStorage = {
  ensureBucket: async () => {}, put: async () => {}, get: async () => null, remove: async () => {}, publicUrl: () => "", signedUploadUrl: async () => "", signedDownloadUrl: async () => "",
};

function setup() {
  const reindexed: string[] = [];
  const deps: ClaimDeps = { db, limiter: new MemoryRateLimiter(buckets), storage, encryptionKey: TEST_KEY, appUrl: "https://app.test", bioFetch: false, oauth: { youtube: youtubeOAuth(null) }, reindex: async (ids) => { reindexed.push(...ids); } };
  const core = createClaimCore(deps);
  return { deps, core, claims: createClaimService(deps, core), reindexed };
}

/** A person already verified on a listed Instagram account (their anchor), through the emailed claim link. */
async function anchored(s: ReturnType<typeof setup>, email: string, handle: string): Promise<Identity> {
  const creatorId = await addCreator(db, { displayName: handle, primaryHandle: handle, profiles: [{ platform: "instagram", handle, followers: 40_000 }],
    contacts: [{ kind: "email", value: email, trust: "unverified", source: "bio" }] });
  const who = await person(email);
  const link = await db.withSystem((tx) => s.claims.issueClaimLink(tx, creatorId, sha256Hex(email)));
  expect((await s.claims.startFromToken(who, new URL(link ?? "https://x/?t=").searchParams.get("t") ?? "", "owner", "1.1.1.1")).outcome).toBe("verified");
  return who;
}

async function person(email: string): Promise<Identity> {
  const { userId } = await createTestWorkspace();
  await ownerQuery(`update wp.users set email = '${email}', email_confirmed_at = now(), email_confirmed_for = '${email}' where id = '${userId}'`);
  await db.withSystem((tx) => repo.acceptAgreement(tx, userId, "creator-2026-12-26-draft"));
  return { userId, email };
}

/** A completed removal request for this link: the do-not-re-add entry the eraser writes (removal origin). */
async function removed(url: string, platform = "facebook") {
  const [r] = await ownerQuery<{ id: string }>(`insert into gcp.removal_requests (urls, status) values ('{${url}}', 'processed') returning id`);
  await ownerQuery(`insert into gcp.creator_suppressions (url_hash, platform, removal_request_id) values ('${urlHash(url)}', '${platform}', '${r?.id ?? ""}')`);
}

const staffer = async () => (await ownerQuery<{ id: string }>(`insert into staff.staff_users (email, name, password_hash, totp_secret_encrypted, role) values ('r-${randomUUID().slice(0, 6)}@mushin.pk', 'R', 'hash', 'enc', 'admin') returning id`))[0]?.id ?? "";
const staffApprove = (s: ReturnType<typeof setup>, claimId: string) => db.withSystem(async (tx) => {
  const c = (await repo.claimById(tx, claimId)) as repo.ClaimRow;
  return s.core.verify(tx, c, "tier3d_screenshot", { reviewedBy: await staffer(), evidenceUrl: null });
});
/** The staff console's claim decisions, through the real route. */
async function staffApi(s: ReturnType<typeof setup>) {
  const tokens = createStaffTokens("s".repeat(48));
  const staff = createStaffModule({ db, tokens, encryptionKey: TEST_KEY });
  const portal = createCreatorPortalModule({ ...s.deps, requireStaff: staff.requireStaff });
  const noop = async () => {};
  const api = await buildTestApp({ guards: { customer: noop, idempotent: noop }, modules: [staff.module, portal.module] });
  const acct = await staff.createStaffAccount({ email: `admin-${randomUUID().slice(0, 6)}@mushin.pk`, name: "admin", role: "admin" });
  const headers = { authorization: `Bearer ${await staffToken(tokens, acct.id, "admin")}` };
  const decide = async (claimId: string, decision: string, reason = "Staff review of a re-listed page") =>
    (await api.inject({ method: "POST", url: `/admin/v1/creator-claims/${claimId}/decision`, headers, payload: { decision, reason } })).statusCode;
  return { api, decide };
}

/** A removed Facebook page, re-listed by its verified owner and approved: the removal is lifted. */
async function relisted(s: ReturnType<typeof setup>) {
  await removed("https://facebook.com/johnsmith55");
  const [r] = await ownerQuery<{ removal_request_id: string }>(`select removal_request_id from gcp.creator_suppressions`);
  const p = await anchored(s, "p@x.pk", "john.smith.ig");
  const claim = await s.claims.startFromUrl(p, "https://facebook.com/john.smith.55", "owner", "1.1.1.1", true);
  expect((await staffApprove(s, claim.claimId)).outcome).toBe("verified");
  expect(await ownerQuery(`select 1 from gcp.creator_suppressions`)).toEqual([]);
  return { claimId: claim.claimId, removalId: r?.removal_request_id, owner: p };
}

/** Signed-in customer routes (portal + account deletion); the person comes from a test header, as in portal-flow. */
async function signedIn(s: ReturnType<typeof setup>, p: Identity) {
  const portal = createCreatorPortalModule({ ...s.deps, requireStaff: () => async () => {} });
  const identity = createIdentityModule({ db, autoTrial: null, onAccountDeleted: () => portal.undoStaleRelists() });
  const [ws] = await ownerQuery<{ id: string }>(`select id from wp.workspaces where owner_user_id = '${p.userId}'`);
  const app = await buildTestApp({
    guards: {
      customer: async (req) => {
        if (req.headers["x-test-user"] !== p.email) throw new AppError("UNAUTHENTICATED", "Authentication required");
        req.customer = { userId: p.userId, email: p.email } as never;
        req.tenant = { userId: p.userId, workspaceId: ws?.id ?? "", requestId: "req-relist", role: "owner" };
      },
      idempotent: async () => {},
    },
    modules: [identity.module, portal.module],
  });
  return { app, headers: { "x-test-user": p.email } };
}

const entries = () => ownerQuery<{ removal_request_id: string | null; banned_creator_id: string | null }>(`select removal_request_id, banned_creator_id from gcp.creator_suppressions`);
const fbPending = async () => (await ownerQuery<{ pending: boolean }>(`select pending_creator_verification pending from gcp.creator_profiles where platform = 'facebook'`)).map((r) => r.pending);
const facebookCreators = () => ownerQuery<{ status: string }>(`select c.status from gcp.creators c join gcp.creator_profiles p on p.creator_id = c.id where p.platform = 'facebook'`);
const events = async () => (await ownerQuery<{ kind: string }>(`select kind from creator.security_events order by created_at`)).map((e) => e.kind);
const refused = { code: "CONFLICT", details: { reason: "do_not_re_add" } };

describe("creator portal vs the do-not-re-add list", () => {
  it("a removed page: no unverified or managing account can add it back, under any spelling, and nothing hidden is created", async () => {
    const s = setup();
    await removed("https://facebook.com/johnsmith55");
    const p = await person("p@x.pk");
    for (const url of ["https://facebook.com/john.smith55", "https://www.facebook.com/JohnSmith55", "https://m.facebook.com/John.Smith.55?ref=bookmarks"]) {
      await expect(s.claims.startFromUrl(p, url, "owner", "1.1.1.1")).rejects.toMatchObject(refused);
    }
    // Ticking "list it again" changes nothing for an account that is not verified: same answer, nothing written.
    await expect(s.claims.startFromUrl(p, "https://facebook.com/johnsmith55", "owner", "1.1.1.1", true)).rejects.toMatchObject(refused);
    // Consent counts only from the account's owner, never from someone managing it.
    await expect(s.claims.startFromUrl(await person("m@x.pk"), "https://facebook.com/johnsmith55", "authorized_manager", "1.1.1.1", true)).rejects.toMatchObject(refused);
    expect(await facebookCreators()).toEqual([]);
    expect(await ownerQuery(`select 1 from creator.claims`)).toEqual([]);
    expect(await ownerQuery(`select 1 from creator.relist_consents`)).toEqual([]);
    expect(await events()).toEqual(Array(5).fill("suppressed_link_refused"));
    // Instagram, TikTok and YouTube links on the list are refused the same way.
    await removed("https://instagram.com/gone.creator", "instagram");
    await expect(s.claims.startFromUrl(p, "https://www.instagram.com/gone.creator/", "owner", "1.1.1.1")).rejects.toMatchObject(refused);
  });

  it("a banned creator's page: refused for everyone, its verified owner too, consent or not", async () => {
    const s = setup();
    const creatorId = await addCreator(db, { displayName: "Banned", primaryHandle: "banned.ig", profiles: [{ platform: "instagram", handle: "banned.ig", followers: 40_000 }],
      contacts: [{ kind: "email", value: "b@x.pk", trust: "unverified", source: "bio" }] });
    await ownerQuery(`insert into gcp.creator_profiles (creator_id, platform, handle, canonical_url, added_via) values ('${creatorId}', 'facebook', 'banned.page', 'https://facebook.com/banned.page', 'staff')`);
    // Its owner verified the Instagram account before the ban.
    const owner = await person("b@x.pk");
    const url = await db.withSystem((tx) => s.claims.issueClaimLink(tx, creatorId, sha256Hex("b@x.pk")));
    const verified = await s.claims.startFromToken(owner, new URL(url ?? "https://x/?t=").searchParams.get("t") ?? "", "owner", "1.1.1.1");
    expect(verified.outcome).toBe("verified");
    await ownerQuery(`update gcp.creators set status = 'trashed', trashed_at = now(), trash_banned = true where id = '${creatorId}'`);
    await ownerQuery(`select gcp.ban_creator_links('${creatorId}')`);
    for (const link of ["https://www.facebook.com/BannedPage", "https://facebook.com/banned.page", "https://instagram.com/banned.ig"]) {
      for (const relist of [false, true]) await expect(s.claims.startFromUrl(owner, link, "owner", "1.1.1.1", relist)).rejects.toMatchObject(refused);
    }
    // An entry whose origin is unknown (a restored backup keeps only hashes) counts as a ban.
    await ownerQuery(`insert into gcp.creator_suppressions (url_hash, platform) values ('${urlHash("https://tiktok.com/@unknown.origin")}', 'tiktok')`);
    await expect(s.claims.startFromUrl(owner, "https://tiktok.com/@unknown.origin", "owner", "1.1.1.1", true)).rejects.toMatchObject(refused);
    expect(await ownerQuery(`select 1 from creator.relist_consents`)).toEqual([]);
  });

  it("its verified owner can list a removed page again: consent recorded, hidden until verified, then the removal is lifted", async () => {
    const s = setup();
    await removed("https://facebook.com/johnsmith55");
    const p = await anchored(s, "p@x.pk", "john.smith.ig");
    const claim = await s.claims.startFromUrl(p, "https://www.facebook.com/John.Smith.55", "owner", "1.1.1.1", true);
    expect(claim.outcome).toBe("linked_pending"); // waits for its own proof (Anchor-and-Link)
    expect(await facebookCreators()).toEqual([{ status: "hidden" }]);
    expect(await ownerQuery(`select consent_version, url_hash from creator.relist_consents`)).toEqual([{ consent_version: repo.RELIST_CONSENT_VERSION, url_hash: urlHash("https://facebook.com/johnsmith55") }]);
    expect(await ownerQuery(`select 1 from gcp.creator_suppressions`)).toHaveLength(1);
    // Another account cannot ride on that consent: it is refused while the page waits for its owner.
    await expect(s.claims.startFromUrl(await person("q@x.pk"), "https://facebook.com/johnsmith55", "owner", "2.2.2.2")).rejects.toMatchObject(refused);

    expect((await staffApprove(s, claim.claimId)).outcome).toBe("verified");
    expect(await facebookCreators()).toEqual([{ status: "active" }]);
    expect(await ownerQuery(`select 1 from gcp.creator_suppressions`)).toEqual([]);
    expect(await events()).toEqual(["relist_consented", "suppressed_link_refused", "relist_completed"]);
  });

  it("without the owner's consent row, verification leaves a relisted page hidden and on the list", async () => {
    const s = setup();
    await removed("https://facebook.com/janedoe99");
    const p = await anchored(s, "p@x.pk", "jane.doe.ig");
    const claim = await s.claims.startFromUrl(p, "https://facebook.com/jane.doe.99", "owner", "1.1.1.1", true);
    // The database checks again at the lift: here the consent names another link, so nothing is lifted.
    await ownerQuery(`update creator.relist_consents set url_hash = '${"0".repeat(64)}'`);
    expect((await staffApprove(s, claim.claimId)).outcome).toBe("verified");
    expect(await facebookCreators()).toEqual([{ status: "hidden" }]);
    expect(await ownerQuery(`select 1 from gcp.creator_suppressions`)).toHaveLength(1);
  });

  it("marking the re-listing account an impersonator puts the removal back on the list (review, 28 Dec)", async () => {
    const s = setup();
    const { api, decide } = await staffApi(s);
    const { claimId, removalId } = await relisted(s);
    expect(await decide(claimId, "mark_impersonator", "Not the person who asked for removal")).toBe(200);
    expect(await ownerQuery(`select url_hash, removal_request_id, banned_creator_id from gcp.creator_suppressions`)).toEqual([
      { url_hash: urlHash("https://facebook.com/johnsmith55"), removal_request_id: removalId, banned_creator_id: null },
    ]);
    expect(await ownerQuery(`select restored_at is not null restored from creator.relist_lifts`)).toEqual([{ restored: true }]);
    expect(await ownerQuery(`select pending_creator_verification pending from gcp.creator_profiles where platform = 'facebook'`)).toEqual([{ pending: true }]);
    expect(await facebookCreators()).toEqual([{ status: "hidden" }]);
    expect(await events()).toContain("relist_restored");
    await api.close();
  });

  it("freezing the re-listing claim hides the page and puts the removal back; unfreezing lifts it again; rejecting after a freeze keeps it", async () => {
    const s = setup();
    const { api, decide } = await staffApi(s);
    const { claimId, removalId } = await relisted(s);
    expect(await decide(claimId, "freeze")).toBe(200);
    expect(await entries()).toEqual([{ removal_request_id: removalId, banned_creator_id: null }]);
    expect(await fbPending()).toEqual([true]);
    expect(await facebookCreators()).toEqual([{ status: "hidden" }]);

    expect(await decide(claimId, "unfreeze")).toBe(200); // the consent already recorded stands
    expect(await entries()).toEqual([]);
    expect(await fbPending()).toEqual([false]);
    expect(await ownerQuery(`select restored_at is not null restored from creator.relist_lifts order by lifted_at`)).toEqual([{ restored: true }, { restored: false }]);

    expect(await decide(claimId, "freeze")).toBe(200);
    expect(await decide(claimId, "reject")).toBe(200);
    expect(await entries()).toEqual([{ removal_request_id: removalId, banned_creator_id: null }]);
    expect(await fbPending()).toEqual([true]);
    await api.close();
  });

  it("a re-listed page stands only on its consenting owner's claim, whoever else vouches for it (reviews, 28 Dec)", async () => {
    const s = setup();
    const { api, decide } = await staffApi(s);
    const { claimId, removalId } = await relisted(s);
    // A second verified account (a manager) on the same page, added once the removal was lifted.
    const m = await anchored(s, "m@x.pk", "john.manager.ig");
    const managed = await s.claims.startFromUrl(m, "https://facebook.com/johnsmith55", "authorized_manager", "1.1.1.1");
    expect((await staffApprove(s, managed.claimId)).outcome).toBe("verified");
    const back = [{ removal_request_id: removalId, banned_creator_id: null }];

    expect(await decide(managed.claimId, "freeze")).toBe(200); // the owner's claim still stands
    expect([await fbPending(), await entries()]).toEqual([[false], []]);
    expect(await decide(claimId, "freeze")).toBe(200); // a frozen manager does not vouch
    expect([await fbPending(), await entries()]).toEqual([[true], back]);
    expect(await decide(claimId, "unfreeze")).toBe(200);
    expect([await fbPending(), await entries()]).toEqual([[false], []]);
    expect(await decide(managed.claimId, "unfreeze")).toBe(200);
    expect(await decide(claimId, "mark_impersonator", "Not the person who asked for removal")).toBe(200);
    expect([await fbPending(), await entries()]).toEqual([[true], back]); // a verified manager does not vouch either
    expect(await facebookCreators()).toEqual([{ status: "hidden" }]);
    await api.close();
  });

  it("a lift put back on a link banned meanwhile is merged in, so lifting the ban keeps the removal (review, 28 Dec)", async () => {
    const s = setup();
    const { claimId, removalId } = await relisted(s);
    const banned = await addCreator(db, { displayName: "Banned", primaryHandle: "banned.one", profiles: [{ platform: "instagram", handle: "banned.one", followers: 20_000 }] });
    await ownerQuery(`insert into gcp.creator_suppressions (url_hash, platform, banned_creator_id) values ('${urlHash("https://facebook.com/johnsmith55")}', 'facebook', '${banned}')`);
    await ownerQuery(`update gcp.creator_profiles set pending_creator_verification = true where platform = 'facebook'`);
    await db.withSystem((tx) => repo.undoStaleRelists(tx, claimId));
    expect(await entries()).toEqual([{ removal_request_id: removalId, banned_creator_id: banned }]);
    await ownerQuery(`select platform.staff_lift_ban('${banned}')`);
    expect(await entries()).toEqual([{ removal_request_id: removalId, banned_creator_id: null }]);
  });

  it("unfreezing does not list a page again that was banned while it was frozen", async () => {
    const s = setup();
    const { api, decide } = await staffApi(s);
    const { claimId, removalId } = await relisted(s);
    expect(await decide(claimId, "freeze")).toBe(200);
    const [home] = await ownerQuery<{ creator_id: string }>(`select creator_id from gcp.creator_profiles where platform = 'facebook'`);
    await ownerQuery(`select gcp.ban_creator_links('${home?.creator_id ?? ""}')`); // what a staff ban in Creator Checks records
    expect(await decide(claimId, "unfreeze")).toBe(200);
    expect([await fbPending(), await entries()]).toEqual([[true], [{ removal_request_id: removalId, banned_creator_id: home?.creator_id }]]);
    expect(await facebookCreators()).toEqual([{ status: "hidden" }]);
    await api.close();
  });

  it("a removal request that arrives after the owner's consent stops the page being listed again; a rejected one does not", async () => {
    const s = setup();
    const { api, decide } = await staffApi(s);
    const { claimId, removalId } = await relisted(s);
    const request = (status: string) => ownerQuery(`insert into gcp.removal_requests (urls, status) values ('{https://facebook.com/john.smith.55}', '${status}')`);
    expect(await decide(claimId, "freeze")).toBe(200);
    await request("rejected");
    expect(await decide(claimId, "unfreeze")).toBe(200);
    expect([await fbPending(), await entries()]).toEqual([[false], []]);
    expect(await decide(claimId, "freeze")).toBe(200);
    await request("received");
    expect(await decide(claimId, "unfreeze")).toBe(200);
    expect([await fbPending(), await entries()]).toEqual([[true], [{ removal_request_id: removalId, banned_creator_id: null }]]);
    await api.close();
  });

  it("a removal request still under review does not end a standing re-listing; a processed one does (review, 28 Dec)", async () => {
    const s = setup();
    const { claimId } = await relisted(s);
    const request = (status: string) => ownerQuery(`insert into gcp.removal_requests (urls, status) values ('{https://facebook.com/john.smith.55}', '${status}')`);
    await request("received");
    await db.withSystem((tx) => repo.undoStaleRelists(tx, claimId));
    expect([await fbPending(), await entries()]).toEqual([[false], []]);
    await request("processed");
    await db.withSystem((tx) => repo.undoStaleRelists(tx, claimId));
    expect(await fbPending()).toEqual([true]);
    expect(await entries()).toHaveLength(1);
  });

  it("deleting the owner's MUSHIN account hides the page they re-listed and puts the removal back", async () => {
    const s = setup();
    const { removalId, owner } = await relisted(s);
    const { app, headers } = await signedIn(s, owner);
    const r = await app.inject({ method: "POST", url: "/v1/me/delete", headers, payload: { confirmEmail: owner.email } });
    expect(r.statusCode).toBe(200);
    expect([await fbPending(), await entries()]).toEqual([[true], [{ removal_request_id: removalId, banned_creator_id: null }]]);
    expect(await facebookCreators()).toEqual([{ status: "hidden" }]);
    await app.close();
  });

  it("a creator asking to delete their portal account hides the page they re-listed and puts the removal back", async () => {
    const s = setup();
    const { removalId, owner } = await relisted(s);
    const { app, headers } = await signedIn(s, owner);
    expect((await app.inject({ method: "POST", url: "/v1/creator/account/deletion-request", headers })).statusCode).toBe(200);
    expect([await fbPending(), await entries()]).toEqual([[true], [{ removal_request_id: removalId, banned_creator_id: null }]]);
    expect(s.reindexed.length).toBeGreaterThan(0);
    await app.close();
  });
});
