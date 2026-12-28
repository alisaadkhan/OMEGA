/**
 * Staged load and race test of the customer API (owner, 10 Dec). Local only: it signs in its own `loadtest_` users
 * through a sign-in stub on :4999 (the customer E2E stub's shape), against an API started with the E2E env
 * (scripts/e2e-customer/env.sh: no paid providers, emails recorded by the mock, never delivered) and a disposable copy of
 * the synthetic catalogue. Refuses any database that is not on localhost.
 *
 *   DATABASE_URL=postgres://postgres@localhost:54330/mushin_load node --import tsx scripts/stress-test.ts \
 *     [--api http://localhost:4000] [--users 1000] [--stages 10,25,50,100,250,500,750,1000] [--seconds 30] [--think 1000-3000]
 *
 * Each virtual user loops: pick a workflow by weight, run its requests, wait the think time. Per stage it prints
 * requests, throughput, p50/p95/p99 per endpoint, errors and the highest number of database connections seen. Then two
 * race tests: 20 simultaneous new searches from an account funded for 5, and 20 simultaneous approaches to one creator.
 * 29 Dec: the mix also opens the Creator Portal and escrow pages, and two portal races run: 20 simultaneous "create my
 * creator account" requests from one person, and 20 simultaneous claim starts for one listed profile. Any server error
 * at any stage, a safety stop or a failed race makes the run exit 1. (Escrow money steps under concurrency are measured
 * by apps/api/src/modules/escrow/escrow-load.int.test.ts: they need a verified creator and the founder's policy.)
 * Clean-up: drop the disposable database afterwards (it holds nothing else).
 * 25 Dec (TEST-002): the search race uses "beauty" (a niche the seeded load catalogue files creators under exactly; "food"
 * is read as the taxonomy niche Food, which the seed files as Food & Drink, so it found nobody and was free). The
 * approach race needs a mailbox: start the API with APPROACH_MAILBOX_USER=<any fixture address>
 * APPROACH_MAILBOX_PASS=not-a-secret APPROACH_IMAP_HOST=127.0.0.1 (loopback: the reply reader can never reach a real
 * mailbox), with NOTIFY_EMAIL_MODE=test so every email is only recorded.
 */
/* eslint-disable @typescript-eslint/no-non-null-assertion -- a test script: indexes into arrays it built itself */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { parseArgs } from "node:util";
import * as jose from "jose";
import postgres from "postgres";
import { createDatabase } from "@mushin/db";
import { createLogger } from "@mushin/core";
import { createCreatorIndexer } from "../apps/api/src/modules/creators/indexer";
import { insertCreator } from "../apps/api/src/modules/creators/index";
import { fixtureCreator } from "../apps/api/src/modules/creators/test-fixtures";

const { values: o } = parseArgs({ options: { api: { type: "string", default: "http://localhost:4000" }, users: { type: "string", default: "1000" }, stages: { type: "string", default: "10,25,50,100,250,500,750,1000" }, seconds: { type: "string", default: "30" }, think: { type: "string", default: "1000-3000" } } });
const dbUrl = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(dbUrl)) throw new Error("DATABASE_URL must be a local database");
const API = o.api;
const N = Number(o.users);
const STAGES = o.stages.split(",").map(Number);
const SECONDS = Number(o.seconds);
const [THINK_MIN, THINK_MAX] = o.think.split("-").map(Number) as [number, number];
const db = postgres(dbUrl, { max: 2, onnotice: () => {} });

// --- Sign-in stub: one ES256 key, tokens in Supabase's claim shape, confirmed emails for the admin lookup.
const SERVICE_KEY = "e2e-service-key-not-a-secret";
const KID = `load-${Date.now()}`;
const ISSUER = "http://localhost:4999/auth/v1";
const { publicKey, privateKey } = await jose.generateKeyPair("ES256", { extractable: true });
const jwk = { ...(await jose.exportJWK(publicKey)), kid: KID, alg: "ES256", use: "sig" };
type User = { sub: string; email: string; token: string; ws?: string };
const users: User[] = [];
for (let i = 0; i < N + 1; i++) {
  const sub = randomUUID();
  const email = `loadtest_${i}@load.test`;
  const token = await new jose.SignJWT({ email, role: "authenticated", user_metadata: { full_name: `Loadtest ${i}`, email_verified: true } })
    .setProtectedHeader({ alg: "ES256", kid: KID }).setIssuer(ISSUER).setAudience("authenticated").setSubject(sub).setIssuedAt().setExpirationTime("6h").sign(privateKey);
  users.push({ sub, email, token });
}
const bySub = new Map(users.map((u) => [u.sub, u]));
const confirmedAt = new Date().toISOString();
const stub = createServer((req, res) => {
  const admin = /^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/.exec(req.url ?? "");
  if (admin && req.headers.apikey === SERVICE_KEY) {
    const u = bySub.get(admin[1] ?? "");
    res.writeHead(u ? 200 : 404, { "content-type": "application/json" });
    return res.end(u ? JSON.stringify({ id: u.sub, email: u.email, email_confirmed_at: confirmedAt }) : "{}");
  }
  if (req.url === "/jwks.json") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ keys: [jwk] }));
  }
  res.writeHead(404);
  res.end();
}).listen(4999, "127.0.0.1");

// --- Measuring.
type Sample = { name: string; ms: number; status: number };
let samples: Sample[] = [];
async function call(u: User, name: string, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const t = performance.now();
  let status: number;
  let json: unknown = null;
  try {
    const r = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${u.token}`, "content-type": "application/json", ...(u.ws ? { "x-workspace-id": u.ws } : {}), ...(method === "GET" ? {} : { "idempotency-key": `load-${randomUUID()}` }), ...extra }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30_000) });
    status = r.status;
    json = await r.json().catch(() => null);
  } catch {
    status = 599; // timeout or connection refused
  }
  samples.push({ name, ms: performance.now() - t, status });
  return { status, json };
}
const pct = (s: number[], p: number) => s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] ?? 0;
const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)] as T;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- Setup: every user signs in once (creates the account and workspace), and gets 100,000 credits.
// Briefs the seeded load catalogue matches (scripts/audit/seed-load-catalogue.ts: five niches in three cities), so
// searches return creators and charged searches really spend credits (TEST-002, 25 Dec).
const TEXTS = ["food", "fashion", "beauty", "technology", "travel", "food lahore", "fashion karachi", "beauty islamabad"];
let price = 50;
let creatorIds: string[] = [];
async function grant(ws: string, amount: number) {
  await db.begin(async (tx) => {
    const [lot] = await tx<{ id: string }[]>`insert into wp.credit_lots (workspace_id, source, amount, remaining, expires_at) values (${ws}, 'topup', ${amount}, ${amount}, null) returning id`;
    await tx`insert into wp.credit_ledger (workspace_id, amount, kind, lot_id, source_ref, note) values (${ws}, ${amount}, 'grant', ${lot!.id}, ${`loadtest:${randomUUID()}`}, 'load test credits')`;
  });
}
async function setup() {
  // The API refreshes signing keys at most every 30 s: wait until this run's key is accepted.
  for (let i = 0; i < 20 && (await call(users[0]!, "setup", "GET", "/v1/me")).status === 401; i++) await sleep(5000);
  let next = 0;
  await Promise.all(Array.from({ length: 50 }, async () => {
    while (next < users.length) {
      const u = users[next++]!;
      const me = await call(u, "setup", "GET", "/v1/me");
      u.ws = (me.json as { workspace?: { id: string } } | null)?.workspace?.id;
      if (!u.ws) throw new Error(`sign-in failed for ${u.email}: ${me.status} ${JSON.stringify(me.json)}`);
    }
  }));
  for (const u of users.slice(0, N)) await grant(u.ws!, 100_000);
  const plans = await call(users[0]!, "setup", "GET", "/v1/billing/plans");
  price = (plans.json as { actionCosts?: { search_existing?: number } } | null)?.actionCosts?.search_existing ?? 50;
  for (const t of TEXTS) {
    const r = await call(users[0]!, "setup", "POST", "/v1/search", { text: t, filters: {}, confirmedCost: price });
    creatorIds.push(...(((r.json as { results?: { id: string }[] } | null)?.results ?? []).map((c) => c.id)));
  }
  creatorIds = [...new Set(creatorIds)];
  if (!creatorIds.length) throw new Error("the catalogue returned no creators");
  // Each user has one campaign and one list, as a working customer would.
  next = 0;
  await Promise.all(Array.from({ length: 50 }, async () => {
    while (next < N) {
      const u = users[next++]!;
      await call(u, "setup", "POST", "/v1/campaigns", { name: `Load campaign ${next}` });
      await call(u, "setup", "POST", "/v1/lists", { name: `Load list ${next}` });
    }
  }));
}

// --- Workflows, by the owner's mix.
const FLOWS: [number, (u: User) => Promise<void>][] = [
  [25, async (u) => { await call(u, "GET /v1/me", "GET", "/v1/me"); await call(u, "GET /v1/billing/summary", "GET", "/v1/billing/summary"); }],
  [40, async (u) => {
    await call(u, "POST /v1/search (catalogue)", "POST", "/v1/search", { text: pick(TEXTS), filters: {}, confirmedCost: price });
    await call(u, "GET /v1/creators/:id (profile)", "GET", `/v1/creators/${pick(creatorIds)}`);
  }],
  [15, async (u) => {
    const c = await call(u, "GET /v1/campaigns", "GET", "/v1/campaigns");
    const id = ((c.json as { campaigns?: { id: string }[] } | null)?.campaigns ?? [])[0]?.id;
    if (id) {
      await call(u, "GET /v1/campaigns/:id", "GET", `/v1/campaigns/${id}`);
      await call(u, "GET /v1/approaches?campaignId", "GET", `/v1/approaches?campaignId=${id}`);
    }
  }],
  [10, async (u) => { await call(u, "POST /v1/search (new, charged)", "POST", "/v1/search", { text: pick(TEXTS), filters: { followersMin: 10_000 + Math.floor(Math.random() * 9_000) }, confirmedCost: price }); }],
  [10, async (u) => { await call(u, "GET /v1/lists", "GET", "/v1/lists"); await call(u, "GET /v1/notifications", "GET", "/v1/notifications"); }],
  // Creator Portal and escrow pages (29 Dec): the creator studio, the brand's deals and its custom offers.
  [10, async (u) => {
    await call(u, "GET /v1/creator/studio", "GET", "/v1/creator/studio");
    await call(u, "GET /v1/deals", "GET", "/v1/deals");
    await call(u, "GET /v1/deals/offers", "GET", "/v1/deals/offers");
  }],
];
const totalWeight = FLOWS.reduce((s, [w]) => s + w, 0);
function flow() {
  let r = Math.random() * totalWeight;
  for (const [w, f] of FLOWS) if ((r -= w) < 0) return f;
  return FLOWS[0]![1];
}

async function stage(vus: number) {
  samples = [];
  let peakConn = 0;
  let stop = false;
  const conn = setInterval(async () => {
    const [r] = await db<{ n: number }[]>`select count(*)::int n from pg_stat_activity where datname = current_database() and backend_type = 'client backend'`;
    peakConn = Math.max(peakConn, r?.n ?? 0);
  }, 500);
  const t0 = performance.now();
  // Users join over the first fifth of the stage, not all at once.
  await Promise.all(Array.from({ length: vus }, async (_, i) => {
    await sleep((i / vus) * SECONDS * 200);
    const u = users[i % N]!;
    while (!stop) {
      await flow()(u);
      await sleep(THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN));
    }
  }).concat([sleep(SECONDS * 1000).then(() => { stop = true; })]));
  clearInterval(conn);
  const wall = (performance.now() - t0) / 1000;
  const names = [...new Set(samples.map((s) => s.name))].sort();
  const rows = names.map((name) => {
    const s = samples.filter((x) => x.name === name);
    const ms = s.map((x) => x.ms).sort((a, b) => a - b);
    const bad = s.filter((x) => x.status >= 500).length;
    return { endpoint: name, n: s.length, p50: Math.round(pct(ms, 50)), p95: Math.round(pct(ms, 95)), p99: Math.round(pct(ms, 99)), err5xx: bad, other4xx: s.filter((x) => x.status >= 400 && x.status < 500).length };
  });
  const all = samples.map((x) => x.ms).sort((a, b) => a - b);
  const summary = { vus, requests: samples.length, rps: Math.round(samples.length / wall), p50: Math.round(pct(all, 50)), p95: Math.round(pct(all, 95)), p99: Math.round(pct(all, 99)), err5xxPct: +((100 * samples.filter((x) => x.status >= 500).length) / Math.max(1, samples.length)).toFixed(2), peakDbConnections: peakConn };
  console.log(JSON.stringify({ stage: summary, endpoints: rows }));
  return summary;
}

/** Race checks that did not hold; any entry makes the run exit 1. */
const failures: string[] = [];

async function raceSearch() {
  const u = users[N]!; // the spare account: funded for exactly 5 searches at the listed price
  // Only these credits: whatever the account started with (a trial) is set aside first, in this disposable copy.
  await db`update wp.credit_lots set remaining = 0 where workspace_id = ${u.ws!}`;
  await grant(u.ws!, 5 * price);
  samples = [];
  const res = await Promise.all(Array.from({ length: 20 }, (_, i) => call(u, "race", "POST", "/v1/search", { text: "beauty", filters: { followersMin: 10_000 + i * 10 }, confirmedCost: price })));
  const [b] = await db<{ lots: number; spent: number; neg: number }[]>`select coalesce(sum(remaining), 0)::int lots, (select coalesce(-sum(amount), 0)::int from wp.credit_ledger where workspace_id = ${u.ws!} and kind = 'spend') spent, count(*) filter (where remaining < 0)::int neg from wp.credit_lots where workspace_id = ${u.ws!}`;
  const ok = res.filter((r) => r.status === 200).length;
  const refused = res.filter((r) => r.status === 402 || r.status === 409).length;
  const other = res.filter((r) => ![200, 402, 409].includes(r.status)).map((r) => r.status);
  // A race only proves something when searches were actually charged (25 Dec: an earlier version charged nothing and
  // still printed pass: true) and every answer was a success or a refusal.
  const pass = (b?.neg ?? 1) === 0 && (b?.spent ?? 0) <= 5 * price && (b?.lots ?? -1) >= 0 && ok >= 1 && (b?.spent ?? 0) > 0 && other.length === 0 && ok + refused === 20;
  if (!pass) failures.push("search race");
  console.log(JSON.stringify({ race: "20 simultaneous new searches, credits for 5", funded: 5 * price, succeeded: ok, refused, other, creditsSpent: b?.spent, balanceLeft: b?.lots, negativeLots: b?.neg, pass }));
}

/** One person sends "create my creator account" 20 times at once: one account, every answer a success. */
async function raceCreatorAccount() {
  const u = users[1]!;
  const studio = await call(u, "race", "GET", "/v1/creator/studio");
  const agreementVersion = (studio.json as { agreementVersion?: string } | null)?.agreementVersion;
  const res = await Promise.all(Array.from({ length: 20 }, () => call(u, "race", "POST", "/v1/creator/account", { agreementVersion })));
  const [a] = await db<{ n: number }[]>`select count(*)::int n from creator.accounts where user_id = ${u.sub}`;
  const statuses = [...new Set(res.map((r) => r.status))];
  const pass = a?.n === 1 && statuses.length === 1 && statuses[0] === 201;
  if (!pass) failures.push("creator account race");
  console.log(JSON.stringify({ race: "20 simultaneous creator account creations, one person", accounts: a?.n, statuses, firstError: res.find((r) => r.status !== 201)?.json, pass }));
}

/**
 * One person starts a claim on the same listed profile 20 times at once: one claim, still waiting for proof (a start
 * never verifies), and the claim limit (10 an hour per person and per IP) holds, so the rest are refused with 429.
 */
async function raceClaim() {
  const u = users[2]!;
  const studio = await call(u, "race", "GET", "/v1/creator/studio");
  await call(u, "race", "POST", "/v1/creator/account", { agreementVersion: (studio.json as { agreementVersion?: string } | null)?.agreementVersion });
  const [p] = await db<{ id: string; url: string }[]>`select id, canonical_url url from gcp.creator_profiles where platform = 'instagram' and canonical_url is not null order by handle limit 1`;
  if (!p) throw new Error("the load catalogue has no Instagram profile to claim");
  const res = await Promise.all(Array.from({ length: 20 }, () => call(u, "race", "POST", "/v1/creator/claims", { url: p.url, relationship: "owner" })));
  const [c] = await db<{ n: number; verified: number }[]>`select count(*)::int n, count(*) filter (where k.state in ('verified_anchor', 'auto_verified_via_anchor'))::int verified
    from creator.claims k join creator.accounts a on a.id = k.account_id where a.user_id = ${u.sub} and k.profile_id = ${p.id}`;
  const started = res.filter((r) => r.status === 201).length;
  const limited = res.filter((r) => r.status === 429).length;
  const ids = new Set(res.flatMap((r) => { const id = (r.json as { claim?: { id?: string } } | null)?.claim?.id; return r.status === 201 && id ? [id] : []; }));
  const pass = c?.n === 1 && c.verified === 0 && started >= 1 && started <= 10 && ids.size === 1 && started + limited === 20;
  if (!pass) failures.push("claim race");
  console.log(JSON.stringify({ race: "20 simultaneous claim starts, one person, one profile", claims: c?.n, verified: c?.verified, started, limited, distinctClaimIds: ids.size, other: res.filter((r) => r.status !== 201 && r.status !== 429).map((r) => r.status), pass }));
}

async function raceApproach() {
  const u = users[0]!;
  const c = await call(u, "race", "GET", "/v1/campaigns");
  const campaignId = ((c.json as { campaigns?: { id: string }[] } | null)?.campaigns ?? [])[0]?.id;
  // A synthetic creator whose email is sealed with the key the API runs with (DATA_ENCRYPTION_KEY from the E2E env;
  // the fixtures' TEST_KEY is a different key, so the API could not open it: 500 on 25 Dec), so the approach can be
  // prepared; the mock email provider records it, nothing is delivered. The address is on the owner's fixture
  // subdomain: reserved domains such as example.com are refused as unusable, so no approach could start (TEST-002).
  const apiKey = Buffer.from(process.env.DATA_ENCRYPTION_KEY ?? "", "base64");
  if (apiKey.length !== 32) throw new Error("set DATA_ENCRYPTION_KEY to the API's key (source scripts/e2e-customer/env.sh)");
  const fx = createDatabase(dbUrl, { max: 1, applicationName: "stress-race" });
  const raceCreator = fixtureCreator({ displayName: "Loadtest Race Creator", niches: ["Food & Drink"], profiles: [{ followers: 25_000, bio: "Food creator in Lahore" }], contacts: [{ kind: "email", value: "race-creator@e2e-fixtures.mushiniq.com", trust: "unverified", source: "bio" }] });
  const creatorId = await fx.withSystem((tx) => insertCreator(tx, raceCreator, apiKey));
  await db`update gcp.creators set account_type = 'INDIVIDUAL_CREATOR', account_type_confidence = 'high', niche_main = 'Food & Drink' where id = ${creatorId}`;
  // Indexed the way production does it, so it passes the same search gate as every other creator.
  await createCreatorIndexer({ db: fx, index: null, logger: createLogger({ level: "silent" }) }).sync([creatorId]);
  await fx.close();
  // Approach needs a paid plan: this test account is put on Growth in the disposable copy.
  await db`update wp.subscriptions set plan_id = 'growth', status = 'active', trial_ends_at = null, current_period_start = now(), current_period_end = now() + interval '30 days' where workspace_id = ${u.ws!}`;
  const before = await db<{ n: number }[]>`select coalesce(sum(remaining), 0)::int n from wp.credit_lots where workspace_id = ${u.ws!}`;
  const message = "Hello, we would like to work with you on a short campaign this month. Are you available?";
  let res: { status: number; json: unknown }[] = [];
  for (const cost of [100, 250, 500, 750]) {
    res = await Promise.all(Array.from({ length: 20 }, () => call(u, "race", "POST", "/v1/approaches", { creatorId, campaignId, message, confirmedCost: cost }, { "idempotency-key": `race-${randomUUID()}` })));
    console.log(JSON.stringify({ approachAttempt: cost, statuses: res.map((r) => r.status).join(","), sample: res.find((r) => r.status !== 201 && r.status !== 409)?.json }).slice(0, 600));
    if (res.some((r) => r.status === 201)) break;
  }
  const after = await db<{ n: number }[]>`select coalesce(sum(remaining), 0)::int n from wp.credit_lots where workspace_id = ${u.ws!}`;
  const threads = await db<{ n: number }[]>`select count(*)::int n from wp.approaches where workspace_id = ${u.ws!} and creator_id = ${creatorId}`.catch(() => [{ n: -1 }]);
  const created = res.filter((r) => r.status === 201).length;
  const statuses = [...new Set(res.map((r) => r.status))];
  const charged = (before[0]?.n ?? 0) - (after[0]?.n ?? 0);
  // Exactly one conversation, charged once; every other request is refused as a duplicate (409). Until 25 Dec this race
  // printed no verdict, so a run where every request failed (500) still ended with exit 0.
  const pass = created === 1 && threads[0]?.n === 1 && charged > 0 && statuses.every((x) => x === 201 || x === 409);
  if (!pass) failures.push("approach race");
  console.log(JSON.stringify({ race: "20 simultaneous approaches, same creator", created, statuses, threads: threads[0]?.n, creditsCharged: charged, firstError: res.find((r) => r.status !== 201)?.json, pass }));
}

try {
  const t = performance.now();
  await setup();
  console.log(JSON.stringify({ setup: { users: users.length, creators: creatorIds.length, searchPrice: price, seconds: Math.round((performance.now() - t) / 1000) } }));
  for (const v of STAGES) {
    const s = await stage(v);
    if (s.err5xxPct > 0) failures.push(`stage ${v}: ${s.err5xxPct}% server errors`);
    // Safety stop: past 10% server errors or a p95 over 15 s, higher stages are not run (and the run fails).
    if (s.err5xxPct > 10 || s.p95 > 15_000) {
      failures.push(`stage ${v} exceeded the safety limit`);
      console.log(JSON.stringify({ stopped: `stage ${v} exceeded the safety limit` }));
      break;
    }
  }
  await raceSearch();
  await raceApproach();
  await raceCreatorAccount();
  await raceClaim();
  console.log(JSON.stringify({ raceChecks: failures.length === 0 ? "PASS" : "FAIL", failed: failures }));
  if (failures.length > 0) process.exitCode = 1;
} finally {
  stub.close();
  await db.end();
}
