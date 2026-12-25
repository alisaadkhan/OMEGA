import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, createTestWorkspace, ownerQuery, resetTables } from "@mushin/db/testing";
import { addCreator } from "../creators/test-fixtures";
import { canTransition, CLAIM_STATES, newClaimToken, sha256Hex } from "./claim-state";

// Migration 0156 (creator portal foundation, overnight CP-4): the database enforces the anti-impersonation rules itself.
const db = createTestDatabase();
beforeEach(resetTables);
afterAll(() => db.close());

async function profileOf(name: string): Promise<string> {
  const creator = await addCreator(db, { displayName: name, profiles: [{ followers: 25_000, bio: "Food" }] });
  const [p] = await ownerQuery<{ id: string }>(`select id from gcp.creator_profiles where creator_id = '${creator}' limit 1`);
  if (!p) throw new Error("no profile");
  return p.id;
}
async function account(): Promise<{ id: string; userId: string }> {
  const { userId } = await createTestWorkspace();
  const [a] = await ownerQuery<{ id: string }>(`insert into creator.accounts (user_id) values ('${userId}') returning id`);
  if (!a) throw new Error("no account");
  return { id: a.id, userId };
}
async function claim(accountId: string, profileId: string, state = "unverified"): Promise<string> {
  const [c] = await ownerQuery<{ id: string }>(`insert into creator.claims (account_id, profile_id, state) values ('${accountId}', '${profileId}', '${state}') returning id`);
  if (!c) throw new Error("no claim");
  return c.id;
}
const proof = (claimId: string, method = "tier3c_bio_code", extra = "") =>
  ownerQuery(`insert into creator.verification_proofs (claim_id, method${extra ? ", evidence_url" : ""}) values ('${claimId}', '${method}'${extra ? `, '${extra}'` : ""})`);
const setState = (claimId: string, state: string, method: string | null = null, anchor: string | null = null) =>
  ownerQuery(`update creator.claims set state = '${state}'${method ? `, method = '${method}'` : ""}${anchor ? `, anchor_claim_id = '${anchor}'` : ""} where id = '${claimId}'`);
async function verifiedAnchor(accountId: string, profileId: string): Promise<string> {
  const id = await claim(accountId, profileId);
  await proof(id);
  await setState(id, "verified_anchor", "tier3c_bio_code");
  return id;
}

describe("creator claims in the database (0156)", () => {
  it("the database transition table matches claim-state.ts for all 64 pairs", async () => {
    const rows = await ownerQuery<{ a: string; b: string; ok: boolean }>(
      `select a, b, creator.claim_transition_allowed(a, b) ok from unnest(array[${CLAIM_STATES.map((s) => `'${s}'`).join(",")}]) a, unnest(array[${CLAIM_STATES.map((s) => `'${s}'`).join(",")}]) b`);
    expect(rows).toHaveLength(64);
    for (const r of rows) expect({ pair: `${r.a}→${r.b}`, ok: r.ok }).toEqual({ pair: `${r.a}→${r.b}`, ok: canTransition(r.a as never, r.b as never) });
  });

  it("zero auto-claim: no claim is born verified, and an extra account needs a verified anchor first", async () => {
    const a = await account();
    const p = await profileOf("Born Verified");
    await expect(ownerQuery(`insert into creator.claims (account_id, profile_id, state, method) values ('${a.id}', '${p}', 'verified_anchor', 'tier1_email')`)).rejects.toThrow(/starts unverified/);
    await expect(claim(a.id, p, "linked_pending")).rejects.toThrow(/verified anchor first/);
  });

  it("verification needs a proof receipt of the same method; a verified claim's method cannot be swapped", async () => {
    const a = await account();
    const id = await claim(a.id, await profileOf("Needs Proof"));
    await expect(setState(id, "verified_anchor", "tier2_oauth")).rejects.toThrow(/proof receipt/);
    await proof(id);
    await expect(setState(id, "verified_anchor", "tier2_oauth")).rejects.toThrow(/proof receipt/);
    await setState(id, "verified_anchor", "tier3c_bio_code");
    await expect(ownerQuery(`update creator.claims set method = 'tier1_email' where id = '${id}'`)).rejects.toThrow(/proof receipt/);
  });

  it("disallowed moves and identity changes are refused", async () => {
    const a = await account();
    const id = await verifiedAnchor(a.id, await profileOf("Stays Verified"));
    await expect(setState(id, "unverified")).rejects.toThrow(/cannot become/);
    await expect(ownerQuery(`update creator.claims set profile_id = '${await profileOf("Other")}' where id = '${id}'`)).rejects.toThrow(/cannot change/);
    await expect(ownerQuery(`update creator.claims set relationship = 'authorized_manager' where id = '${id}'`)).rejects.toThrow(/cannot change/);
  });

  it("one verified owner per social account: the second claimant can be disputed, never verified alongside", async () => {
    const [a, b] = [await account(), await account()];
    const p = await profileOf("Two Claimants");
    await verifiedAnchor(a.id, p);
    const second = await claim(b.id, p);
    await proof(second);
    await expect(setState(second, "verified_anchor", "tier3c_bio_code")).rejects.toThrow(/claims_one_verified_owner|duplicate key/);
    await setState(second, "disputed_claim");
  });

  it("auto-verification via the anchor needs the creator's own verified anchor and link evidence", async () => {
    const [a, b] = [await account(), await account()];
    const anchorA = await verifiedAnchor(a.id, await profileOf("Anchor A"));
    const anchorB = await verifiedAnchor(b.id, await profileOf("Anchor B"));
    const extra = await claim(a.id, await profileOf("Extra Of A"), "linked_pending");
    await expect(ownerQuery(`insert into creator.verification_proofs (claim_id, method) values ('${extra}', 'tier3a_anchor_link')`)).rejects.toThrow(/check constraint/);
    await proof(extra, "tier3a_anchor_link", "https://www.instagram.com/anchor_a/");
    await expect(setState(extra, "auto_verified_via_anchor", "tier3a_anchor_link", anchorB)).rejects.toThrow(/same creator account/);
    await setState(extra, "auto_verified_via_anchor", "tier3a_anchor_link", anchorA);
    const [row] = await ownerQuery<{ state: string }>(`select state from creator.claims where id = '${extra}'`);
    expect(row?.state).toBe("auto_verified_via_anchor");
  });

  it("proof receipts are append-only, even for the database owner", async () => {
    const a = await account();
    const id = await verifiedAnchor(a.id, await profileOf("Append Only"));
    await expect(ownerQuery(`update creator.verification_proofs set method = 'tier1_email' where claim_id = '${id}'`)).rejects.toThrow(/append-only/);
    await expect(ownerQuery(`delete from creator.verification_proofs where claim_id = '${id}'`)).rejects.toThrow(/append-only/);
  });

  it("drafts never stage a locked field", async () => {
    const a = await account();
    const id = await claim(a.id, await profileOf("Draft Rules"));
    await ownerQuery(`insert into creator.profile_drafts (claim_id, field, value) values ('${id}', 'bio', '"Food in Lahore"')`);
    for (const locked of ["followers", "engagement_rate", "verified", "is_minor", "account_type"]) {
      await expect(ownerQuery(`insert into creator.profile_drafts (claim_id, field, value) values ('${id}', '${locked}', '1')`)).rejects.toThrow(/check constraint/);
    }
  });
});

describe("claim tokens (0156)", () => {
  async function token(profileId: string, expires = "now() + interval '14 days'") {
    const t = newClaimToken();
    await ownerQuery(`insert into creator.claim_tokens (token_hash, profile_id, email_hash, expires_at) values (decode('${t.hash.toString("hex")}', 'hex'), '${profileId}', '${sha256Hex("brand@gmail.com")}', ${expires})`);
    return t;
  }
  const consume = (hashHex: string, accountId: string) =>
    db.withSystem((tx) => tx.execute<{ profile_id: string }>(sql`select * from creator.consume_claim_token(decode(${hashHex}, 'hex'), ${accountId}::uuid)`));

  it("is used once, even by two requests at the same moment, and can never be reset", async () => {
    const [a, b] = [await account(), await account()];
    const p = await profileOf("Token Once");
    const t = await token(p);
    const hex = t.hash.toString("hex");
    const results = await Promise.all([consume(hex, a.id), consume(hex, b.id)]);
    expect(results.map((r) => r.length).sort()).toEqual([0, 1]);
    expect((await consume(hex, a.id)).length).toBe(0);
    await expect(ownerQuery(`update creator.claim_tokens set used_at = null, used_by_account_id = null where token_hash = decode('${hex}', 'hex')`)).rejects.toThrow(/used once/);
  });

  it("expired tokens do nothing, and no token may live longer than 14 days", async () => {
    const a = await account();
    const p = await profileOf("Token Expiry");
    await expect(token(p, "now() + interval '15 days'")).rejects.toThrow(/check constraint/);
    const t = await token(p, "now() + interval '1 second'");
    await new Promise((r) => setTimeout(r, 1_100));
    expect((await consume(t.hash.toString("hex"), a.id)).length).toBe(0);
  });
});


/** Drizzle wraps the database error: the reason is in `cause`. */
async function deniedFor(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "allowed";
  } catch (e) {
    return String((e as { cause?: { message?: string } }).cause?.message ?? (e as Error).message);
  }
}

describe("access (0156 RLS)", () => {
  it("a signed-in person reads only their own account and claims; tokens and proofs are never readable by the app role", async () => {
    const [a, b] = [await account(), await account()];
    const mine = await claim(a.id, await profileOf("Mine"));
    await claim(b.id, await profileOf("Theirs"));
    const seen = await db.withUser(a.userId, async (tx) => ({
      accounts: await tx.execute<{ id: string }>(sql`select id from creator.accounts`),
      claims: await tx.execute<{ id: string }>(sql`select id from creator.claims`),
    }));
    expect(seen.accounts.map((r) => r.id)).toEqual([a.id]);
    expect(seen.claims.map((r) => r.id)).toEqual([mine]);
    expect(await deniedFor(db.withUser(a.userId, (tx) => tx.execute(sql`select * from creator.claim_tokens`)))).toMatch(/permission denied/);
    expect(await deniedFor(db.withUser(a.userId, (tx) => tx.execute(sql`select * from creator.verification_proofs`)))).toMatch(/permission denied/);
    expect(await deniedFor(db.withUser(a.userId, (tx) => tx.execute(sql`update creator.claims set state = 'pending_review' where id = ${mine}`)))).toMatch(/permission denied/);
  });
});
