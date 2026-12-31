/* global process, console, URL, fetch, localStorage, setTimeout, Buffer */
// "Try to break it" journey (owner instruction 2026-10-26): runs after journey.mjs on the same isolated database
// (mushin_e2e), through the real UI → API → worker → PostgreSQL, with every paid provider blank. Each check has a test
// id that matches docs/completion/TEST_REGISTER.md. Usage: node breakit.mjs <run-label>
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const [label = "breakit"] = process.argv.slice(2);
const here = pathToFileURL(join(process.env.E2E_OUT ?? join(tmpdir(), "mushin-e2e"), "/"));
const ids = JSON.parse(readFileSync(new URL("identities.json", here), "utf8"));
const ref = process.env.E2E_SUPABASE_REF ?? "localhost";
const shots = new URL(`shots/${label}/`, here);
mkdirSync(shots, { recursive: true });
const PSQL = join(process.env.PG_BIN ?? "", process.platform === "win32" ? "psql.exe" : "psql");
const sql = (q) => execFileSync(PSQL, ["-h", "localhost", "-p", process.env.E2E_PG_PORT ?? "54330", "-U", "postgres", "-d", "mushin_e2e", "-Atc", q], { encoding: "utf8" }).trim();
// The most a search costs, which the customer confirms (owner, 7 Dec: each search draws 50 up to this).
const SEARCH_PRICE = Number(sql("select credits from platform.credit_action_costs where action = 'search_existing'"));
const results = [];
const navRetries = [];
const check = (id, name, ok, detail = "") => {
  results.push({ id, name, ok, detail: String(detail).slice(0, 300) });
  console.log(ok ? "PASS" : "FAIL", "|", id, "|", name, detail ? `| ${String(detail).slice(0, 200)}` : "");
};
const api = async (who, method, path, body, extra = {}) => {
  const r = await fetch(`http://localhost:4000${path}`, { method, headers: { ...(who ? { authorization: `Bearer ${ids[who].token}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...extra }, body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
};
const session = (who) => ({ access_token: ids[who].token, token_type: "bearer", expires_in: ids[who].exp - Math.floor(Date.now() / 1000), expires_at: ids[who].exp, refresh_token: "e2e-local",
  user: { id: ids[who].sub, aud: "authenticated", role: "authenticated", email: ids[who].email, user_metadata: { full_name: ids[who].name }, app_metadata: {}, email_confirmed_at: new Date().toISOString(), created_at: new Date().toISOString() } });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: false, args: ["--headless=new"] /* Chrome 132+ has no --headless=old, which playwright-core 1.48 asks for */ });
const consoleErrors = [];
const serverErrors = [];
// The first-run welcome is a modal: dismissed in advance except where a check is about it ({ welcome: true }).
async function pageAs(who, viewport = { width: 1440, height: 950 }, { welcome = false } = {}) {
  const ctx = await browser.newContext({ viewport });
  if (who) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${ref}-auth-token`, JSON.stringify(session(who))]);
  // The one-time welcome counts as seen (old key, and the redesign's key since 2026-11-16) unless a test asks for it.
  if (who && !welcome) await ctx.addInitScript(([a, b]) => { localStorage.setItem(a, "1"); localStorage.setItem(b, "1"); }, [`mushin.welcomeDismissed.${ids[who].sub}`, `mushin.onboarded.${ids[who].sub}`]);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => consoleErrors.push(`${who}: ${e.message}`));
  p.on("response", (r) => { if (r.status() >= 500 && r.url().includes(":4000")) serverErrors.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
  return p;
}
const shot = (p, n) => p.screenshot({ path: decodeURIComponent(new URL(`${n}.png`, shots).pathname).replace(/^\/([A-Z]:)/, "$1") }).catch(() => {});
const nav = async (p, name) => {
  // Account pages are in the sidebar (owner, 17 Nov: no buttons in the profile area); sidebar labels differ in case.
  if (["Settings", "Credits & billing", "Activity log", "Support"].includes(name)) {
    const drawer = p.getByRole("button", { name: "Open navigation" });
    if (await drawer.isVisible().catch(() => false)) await drawer.click();
    const label = { "Credits & billing": "Credits & Billing", "Activity log": "Activity Log" }[name] ?? name;
    await p.getByRole("navigation", { name: "Main" }).getByRole("button", { name: label, exact: true }).click();
    // Headings that differ from the menu item (redesign 2026-11-16).
    const heading = { Settings: "Account Settings", "Credits & billing": "Credits & Billing" }[name] ?? name;
    await p.getByRole("heading", { name: heading, exact: true }).first().waitFor({ timeout: 15000 });
    return;
  }
  // A click while the dashboard is still loading can be undone by its first render: wait until the page is settled.
  await p.waitForLoadState("networkidle").catch(() => {});
  // The sidebar says "Search" for the Search & Discovery page (redesign 2026-11-16).
  const item = p.getByRole("button", { name: name === "Search & Discovery" ? "Search" : name, exact: true }).first();
  const clicked = await item.elementHandle();
  await item.click();
  // A first click right after the dashboard loads was sometimes ignored (CP-7, 25 Dec: the address stayed /dashboard).
  // Click once more, but say so in the log and count it, so an ignored click is never hidden (register TEST-003).
  const opened = await p.getByRole("heading", { name, exact: true }).first().waitFor({ timeout: 5000 }).then(() => true, () => false);
  if (!opened) {
    navRetries.push(name);
    // Still attached = the click reached a live button that did nothing; detached = the page was re-rendered under it.
    const attached = await clicked?.evaluate((el) => el.isConnected).catch(() => false);
    console.log(`NAV-RETRY ${name}: ${p.url()} :: clicked button still attached: ${attached}`);
    await item.click();
  }
  // On a failure, print what the page showed so the cause is in the run log.
  await p.getByRole("heading", { name, exact: true }).first().waitFor({ timeout: 15000 }).catch(async (e) => {
    console.log(`NAV-DEBUG ${name}: ${p.url()} :: ${(await p.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 600)}`);
    await shot(p, `nav-fail-${name.replace(/\W+/g, "-")}`);
    throw e;
  });
};
const otherWs = (await api("outsider", "GET", "/v1/me")).json?.workspace?.id;
const FX = { main: "fxhomecook", mainName: "Fixture Home Cook" };

// ── Setup: a campaign with the main fixture creator, a revealed contact, on a plan that includes outreach email ──
const camp = await api("owner", "POST", "/v1/campaigns", { name: "Breakit campaign", client: "Shan Foods", status: "draft", platform: null, objective: "", notes: "", budgetMinor: null, startDate: null, endDate: null });
const campaignId = camp.json?.id;
const creatorId = sql(`select p.creator_id from gcp.creator_profiles p where p.handle = '${FX.main}' limit 1`);
await api("owner", "POST", `/v1/campaigns/${campaignId}/creators`, { creatorIds: [creatorId] });
check("SETUP-1", "campaign with the fixture creator exists", Boolean(campaignId) && sql(`select count(*) from wp.campaign_creators where campaign_id = '${campaignId}'`) === "1", `${camp.status} ${camp.text.slice(0, 200)}`);

// ── WEL: first-run welcome card (design 2026-10-27): shown to an empty workspace, hidden once it has work, dismissal kept ──
{
  const fresh = await pageAs("outsider", undefined, { welcome: true });
  await fresh.goto("http://localhost:5173/dashboard");
  await fresh.getByRole("heading", { name: /Welcome back/ }).waitFor({ timeout: 15000 });
  const card = fresh.getByRole("dialog", { name: "Welcome to MUSHIN" });
  // A new user sees the Terms dialog first; the welcome card waits until they are accepted (never two dialogs stacked).
  const terms = fresh.getByRole("dialog", { name: "Before you continue" });
  if (await terms.waitFor({ state: "visible", timeout: 8000 }).then(() => true, () => false)) {
    check("WEL-0", "a new user's welcome card waits behind the Terms dialog (no stacked dialogs)", (await card.count()) === 0);
    await terms.getByRole("checkbox").check();
    await terms.getByRole("button", { name: /Accept|Continue|Agree/ }).click();
    await terms.waitFor({ state: "hidden", timeout: 15000 });
  }
  // isVisible() does not wait (its timeout is ignored): wait for the card, which appears once the workspace data loads.
  const shown = await card.waitFor({ state: "visible", timeout: 15000 }).then(() => true, () => false);
  check("WEL-1", "an empty workspace sees the welcome card, with no claim MUSHIN cannot back (no creator total, no bot detection)", shown && !/3.4M|bot|pod detection|ROI/i.test(await card.innerText().catch(() => "")));
  // Redesign 2026-11-16: the welcome dialog closes with "Go to dashboard" (or starts the tour).
  if (shown) await card.getByRole("button", { name: /Go to dashboard/ }).click();
  await fresh.reload();
  await fresh.getByRole("heading", { name: /Welcome back/ }).waitFor({ timeout: 15000 });
  await fresh.waitForTimeout(1500);
  check("WEL-2", "a dismissed welcome card stays dismissed after reloading", shown && !(await card.isVisible().catch(() => false)));
  await fresh.context().close();
  const busy = await pageAs("owner", undefined, { welcome: true });
  await busy.goto("http://localhost:5173/dashboard");
  await busy.getByRole("heading", { name: /Welcome back/ }).waitFor({ timeout: 15000 });
  await busy.waitForTimeout(1500);
  check("WEL-3", "a workspace with lists or campaigns does not see the welcome card", !(await busy.getByRole("dialog", { name: "Welcome to MUSHIN" }).isVisible().catch(() => false)));
  await busy.context().close();
}

// ── CTY: Pakistan-only catalogue (elig-2): a creator based abroad is kept but unreachable through every customer path ──
{
  const abroad = sql(`select p.creator_id from gcp.creator_profiles p where p.handle = 'fxtorontotech' limit 1`);
  check("CTY-0", "the fixture creator based abroad is stored, with its country decision recorded", Boolean(abroad) && sql(`select country_status || ':' || coalesce(country, '') from gcp.creator_profiles where handle = 'fxtorontotech'`) === "foreign:CA");
  const names = (r) => (r.json?.results ?? []).map((x) => x.displayName);
  const byName = await api("owner", "POST", "/v1/search", { text: "Fixture Toronto Tech", filters: {}, confirmedCost: SEARCH_PRICE });
  const byCountry = await api("owner", "POST", "/v1/search", { text: "tech", filters: { creatorCountry: "CA" }, confirmedCost: SEARCH_PRICE });
  const byPlatform = await api("owner", "POST", "/v1/search", { text: "Toronto tech reviews", filters: { platform: "youtube", niches: ["Tech"] }, confirmedCost: SEARCH_PRICE });
  check("CTY-1", "search by its own name, a country filter or platform/niche filters never returns it", [byName, byCountry, byPlatform].every((r) => r.status === 200 && !names(r).includes("Fixture Toronto Tech")), [byName, byCountry, byPlatform].map((r) => r.status + ":" + names(r).join("|")).join(" / "));
  const byId = await api("owner", "GET", `/v1/creators/${abroad}`);
  check("CTY-2", "opening it by id answers like an unknown id (404)", byId.status === 404, byId.status);
  const byLink = await api("owner", "GET", `/v1/creators/lookup?q=${encodeURIComponent("https://www.youtube.com/@fxtorontotech")}`);
  check("CTY-3", "looking it up by its profile link reveals nothing and offers no add", byLink.status === 200 && (byLink.json?.matches ?? []).length === 0 && byLink.json?.addable === null, JSON.stringify(byLink.json).slice(0, 160));
  const list = await api("owner", "POST", "/v1/lists", { name: `CTY ${randomUUID().slice(0, 6)}`, description: "" });
  const add = await api("owner", "POST", `/v1/lists/${list.json?.id}/members`, { creatorIds: [abroad] }, { "idempotency-key": `brk-${randomUUID()}` });
  check("CTY-4", "adding it to a list through the API is refused with the eligibility reason", add.status >= 400 && add.json?.error?.details?.reason === "creator_ineligible", `${add.status} ${add.json?.error?.details?.reason}`);
  const reveal = await api("owner", "POST", `/v1/creators/${abroad}/reveal`, { confirmedCost: 5 }, { "idempotency-key": `brk-${randomUUID()}` });
  // Owner, 6 Dec: reveal is off for everyone, so it must answer the same for this creator as for an id that does not exist.
  const revealUnknown = await api("owner", "POST", `/v1/creators/${randomUUID()}/reveal`, { confirmedCost: 5 }, { "idempotency-key": `brk-${randomUUID()}` });
  check("CTY-6", "revealing its contacts by id answers like an unknown id (BUG-32)", reveal.status === revealUnknown.status && reveal.status >= 400, `${reveal.status}/${revealUnknown.status}`);
  const refresh = await api("owner", "POST", "/v1/discovery/jobs", { kind: "refresh", creatorId: abroad, confirmedCost: 50 }, { "idempotency-key": `brk-${randomUUID()}` });
  check("CTY-7", "Update info on it by id is refused like an unknown id (BUG-32)", refresh.status === 404, refresh.status);
  check("CTY-5", "the creator record still exists (locked, not deleted)", sql(`select count(*) from gcp.creators where id = '${abroad}'`) === "1");
}

// ── ZR: a search that finds no eligible creator is free (owner decision 2026-10-28), also when fired concurrently ──
{
  const ws = sql(`select m.workspace_id from wp.workspace_members m join wp.users u on u.id = m.user_id where u.email = '${ids.owner.email}' and m.role = 'owner' limit 1`);
  const spends = () => sql(`select count(*) from wp.credit_ledger where workspace_id = '${ws}' and kind = 'spend' and action = 'search_existing'`);
  const balance = async () => (await api("owner", "GET", "/v1/billing/summary")).json?.balance?.available;
  const before = { spends: spends(), balance: await balance() };
  const empties = await Promise.all(Array.from({ length: 10 }, (_, i) => api("owner", "POST", "/v1/search", { text: `zzq empty probe ${i} ${randomUUID().slice(0, 6)}`, filters: {}, confirmedCost: SEARCH_PRICE })));
  check("ZR-1", "ten concurrent searches with no eligible result answer 200, empty, uncharged and complete", empties.every((r) => r.status === 200 && r.json?.results?.length === 0 && r.json?.charged === false && r.json?.creditsCharged === 0 && r.json?.complete === true), empties.map((r) => `${r.status}:${r.json?.creditsCharged}`).join(","));
  check("ZR-2", "the balance and the ledger are unchanged by empty searches", spends() === before.spends && (await balance()) === before.balance, `${before.spends}→${spends()} ${before.balance}→${await balance()}`);
  // "Toronto" is in no other fixture's text; "Fixture Toronto Tech" also matched every fixture on Meilisearch ("Fixture").
  const abroadOnly = await api("owner", "POST", "/v1/search", { text: "Toronto", filters: {}, confirmedCost: SEARCH_PRICE });
  const abroad = sql(`select p.creator_id from gcp.creator_profiles p where p.handle = 'fxtorontotech' limit 1`);
  const abroadIds = (abroadOnly.json?.results ?? []).map((r) => r.id ?? r.creatorId);
  check("ZR-3", "a search whose only match is an excluded (foreign) creator is empty and free", abroadOnly.status === 200 && abroadIds.length === 0 && !abroadIds.includes(abroad) && abroadOnly.json?.charged === false, `${abroadOnly.status} results=${abroadIds.length} charged=${abroadOnly.json?.charged}`);
}

// ── FEE / TA: the search fee before the click; the monthly testing allowance on the Billing page ──
{
  const p = await pageAs("owner");
  await p.goto("http://localhost:5173/dashboard");
  await nav(p, "Search & Discovery");
  await p.getByPlaceholder(/Find Pakistani creators/).waitFor({ timeout: 15000 });
  // Owner, 22 Nov: the search page no longer carries the fee note (the price is confirmed when a search is charged).
  check("FEE-1", "the search page has no fee note", (await p.getByTestId("search-fee-note").count()) === 0);
  await p.context().close();
  const summary = await api("outsider", "GET", "/v1/billing/summary");
  const ta = summary.json?.testingAllowance;
  const ws = summary.json ? sql(`select w.id from wp.workspaces w join wp.workspace_members m on m.workspace_id = w.id join wp.users u on u.id = m.user_id where u.email = '${ids.outsider.email}' and m.role = 'owner' limit 1`) : "";
  const grants = ws ? sql(`select count(*) from wp.credit_ledger where workspace_id = '${ws}' and kind = 'grant' and source_ref like 'testing:%'`) : "";
  check("TA-1", "a new account's first workspace shows 500 monthly testing credits, renewing at 00:00 PKT on the 1st, granted once", ta?.monthlyCredits === 500 && /T19:00:00\.000Z$/.test(ta?.renewsAt ?? "") && grants === "1", `${JSON.stringify(ta)} grants=${grants}`);
  const b = await pageAs("outsider");
  await b.goto("http://localhost:5173/dashboard");
  await nav(b, "Credits & billing");
  check("TA-2", "the Billing page shows the testing credits left and when they renew", /Testing credits: [\d,]+ of 500 left this month/.test(await b.getByTestId("testing-allowance").innerText({ timeout: 15000 }).catch(() => "")));
  await b.context().close();
}

// ── BT: pay by bank transfer (owner, 8 Dec): QR and account details, a receipt photo, then "waiting for review" ──
{
  const b = await pageAs("outsider");
  await b.goto("http://localhost:5173/dashboard");
  await nav(b, "Credits & billing");
  const byBank = b.getByRole("button", { name: "Pay by bank transfer" });
  await (await byBank.isVisible({ timeout: 10000 }).catch(() => false) ? byBank : b.getByRole("button", { name: "Choose a Plan" })).click().catch(() => {});
  await b.getByRole("dialog", { name: "Plans and credit top-ups" }).getByRole("button", { name: /^Choose (?!a Plan)/ }).first().click({ timeout: 15000 }).catch(() => {});
  const dialog = b.getByRole("dialog", { name: "Pay by bank transfer" });
  await dialog.getByText("PK32HABB0002257900829903").waitFor({ timeout: 15000 }).catch(() => {});
  const qrLoaded = await dialog.getByRole("img", { name: /HBL QR code/ }).evaluate((i) => i.complete && i.naturalWidth > 100).catch(() => false);
  const details = (await dialog.innerText().catch(() => "")).replace(/\s+/g, " ");
  if (!qrLoaded) await b.screenshot({ path: join(tmpdir(), "mushin-e2e-bt1.png") }).catch(() => {});
  check("BT-1", "the bank transfer dialog shows the HBL QR, account title, number, IBAN and the amount to send", qrLoaded && /Ali Saad Khan/.test(details) && /02257900829903/.test(details) && /Amount to send/i.test(details), details.slice(0, 200));
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await dialog.locator('input[type="file"]').setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: png }).catch(() => {});
  await dialog.getByRole("button", { name: "Send receipt" }).click().catch(() => {});
  const received = await dialog.getByText(/Receipt received/).waitFor({ timeout: 15000 }).then(() => true, () => false);
  await dialog.getByRole("button", { name: "Done" }).click().catch(() => {});
  const waiting = await b.getByTestId("bank-transfers").getByText("Waiting for review").isVisible({ timeout: 10000 }).catch(() => false);
  const stored = (await api("outsider", "GET", "/v1/billing/bank-transfers")).json?.proofs ?? [];
  check("BT-2", "sending a receipt photo stores it as pending and Billing shows it waiting for review", received && waiting && stored.length === 1 && stored[0].status === "pending", JSON.stringify(stored).slice(0, 200));
  await b.context().close();
}

// ── REV: "Leave a review" was removed from every page (owner, 29 Nov) ──
{
  const p = await pageAs("owner");
  await p.goto("http://localhost:5173/dashboard");
  const seen = [];
  // The dashboard (where the review form used to sit) first, then the other pages through the sidebar.
  await p.getByRole("heading", { name: /Welcome back/ }).first().waitFor({ timeout: 30000 }).catch(() => {});
  for (const page of ["Dashboard", "Search & Discovery", "Shortlists", "Campaigns", "Support"]) {
    if (page !== "Dashboard") await nav(p, page);
    await p.waitForTimeout(800);
    if ((await p.getByText(/Leave a review|Tell us how the trial went/).count()) > 0) seen.push(page);
  }
  check("REV-1", "no page offers Leave a review or the trial review form", seen.length === 0, seen.join(", "));
  await p.context().close();
}

// ── OUT: the campaign Outreach page was removed (owner, 29 Nov) ──
{
  const p = await pageAs("owner");
  await p.goto(`http://localhost:5173/dashboard`);
  await nav(p, "Campaigns");
  await p.getByRole("button", { name: /Breakit campaign/ }).first().click();
  await p.getByRole("heading", { name: "Breakit campaign" }).waitFor();
  check("OUT-0", "a campaign has no Outreach tab and no outreach composer", (await p.getByRole("tab", { name: /Outreach/ }).count()) === 0 && (await p.getByRole("button", { name: "New Outreach" }).count()) === 0);
  await p.context().close();
}

// ── SEC: cross-workspace access with modified ids (API; hidden buttons are not a control) ──
{
  const outsiderDraft = await api("outsider", "GET", `/v1/campaigns/${campaignId}/creators/${creatorId}/email-draft`);
  check("SEC-1", "another workspace cannot open this campaign's email draft", outsiderDraft.status === 404, outsiderDraft.status);
  const outsiderSend = await api("outsider", "POST", `/v1/campaigns/${campaignId}/creators/${creatorId}/emails`, { manualEmail: "x@shanfoods.pk", subject: "x", body: "y", confirm: true }, { "idempotency-key": `brk-${randomUUID()}` });
  check("SEC-2", "another workspace cannot send through this campaign", [403, 404].includes(outsiderSend.status), outsiderSend.status);
  const imports = await api("owner", "POST", "/v1/imports", { source: "Breakit", csv: `profile_url,email\nhttps://instagram.com/${FX.main},owner-import@shanfoods.pk` }, { "idempotency-key": `brk-${randomUUID()}` });
  const importId = imports.json?.id;
  check("IMP-1", "an import through the API answers row by row", imports.status === 201 && imports.json?.counts?.total === 1, imports.status);
  check("SEC-3", "another workspace cannot read the import", (await api("outsider", "GET", `/v1/imports/${importId}`)).status === 404);
  check("SEC-4", "unauthenticated requests are refused", (await api(null, "GET", "/v1/imports")).status === 401 && (await api(null, "GET", `/v1/campaigns/${campaignId}/creators/${creatorId}/email-draft`)).status === 401);
  const expired = await api("expired", "GET", "/v1/me");
  check("SEC-5", "an expired session is refused", expired.status === 401, expired.status);
  const forged = await api(null, "POST", "/webhooks/resend", JSON.stringify({ type: "email.bounced", data: { email_id: "x" } }), { "content-type": "application/json", "svix-id": "msg_1", "svix-timestamp": String(Math.floor(Date.now() / 1000)), "svix-signature": "v1,AAAA" });
  check("SEC-6", "a forged email webhook is rejected (or not served in test mode)", [401, 404].includes(forged.status), forged.status);
  const badJson = await api("owner", "POST", "/v1/imports", "{not json", { "idempotency-key": `brk-${randomUUID()}` });
  check("SEC-7", "malformed JSON is a clean 400 without internals", badJson.status === 400 && !/at \w+ \(|node_modules|stack/i.test(badJson.text), badJson.status);
  const inj = await api("owner", "POST", "/v1/search", { text: "food'; drop table gcp.creators; --", filters: {}, confirmedCost: SEARCH_PRICE });
  check("SEC-8", "SQL injection text in search is treated as text", [200, 402, 409].includes(inj.status) && sql(`select count(*) > 0 from gcp.creators`) === "t", inj.status);
  const xssName = await api("owner", "POST", "/v1/campaigns", { name: `<img src=x onerror="window.__xss=1">`, client: "", status: "draft", platform: null, objective: "", notes: "", budgetMinor: null, startDate: null, endDate: null });
  const p = await pageAs("owner");
  await p.goto(`http://localhost:5173/dashboard`);
  await nav(p, "Campaigns");
  await p.waitForTimeout(1000);
  check("SEC-9", "a campaign name with HTML is shown as text and never runs", xssName.status === 201 && (await p.evaluate(() => globalThis.__xss)) === undefined && (await p.getByText('<img src=x onerror="window.__xss=1">').count()) > 0);
  await p.context().close();
}

// ── UPL: upload creators from Search (owner, 29 Nov): preview, price per creator found, always shown to the uploader ──
{
  const ws = sql(`select m.workspace_id from wp.workspace_members m join wp.users u on u.id = m.user_id where u.email = '${ids.owner.email}' and m.role = 'owner' limit 1`);
  const p = await pageAs("owner");
  await p.goto(`http://localhost:5173/dashboard`);
  await nav(p, "Shortlists");
  check("UPL-0", "Shortlists no longer offers Import creators", (await p.getByRole("button", { name: "Import creators" }).count()) === 0);
  await nav(p, "Search & Discovery");
  await p.getByRole("button", { name: "+ Add creator" }).first().click();
  const d = p.getByRole("dialog", { name: "Upload creators" });
  await d.getByLabel("Creators").fill(`https://youtube.com/@${FX.main}
@${FX.main}
not a creator!`);
  await d.getByLabel(/Usernames are on/).selectOption("youtube");
  await d.getByRole("button", { name: "Check file" }).click();
  await d.getByText(/× \d+ credits =/).waitFor({ timeout: 20000 });
  const pt = (await d.innerText()).replace(/\s+/g, " ");
  const price = Number(sql(`select credits from platform.credit_action_costs where action = 'upload_creator'`));
  check("UPL-1", "the preview marks ready, repeated and unusable lines and states the price before charging", /Ready/.test(pt) && /Already in this file/.test(pt) && /Not a creator link/.test(pt) && pt.includes(`1 × ${price} credits = ${price} credits`), pt.slice(0, 200));
  const before = (await api("owner", "GET", "/v1/billing/summary")).json.balance.available;
  await d.getByRole("button", { name: new RegExp(`Upload for ${price} credits`) }).click();
  await d.getByText("Added").first().waitFor({ timeout: 20000 });
  const after = (await api("owner", "GET", "/v1/billing/summary")).json.balance.available;
  check("UPL-2", "a creator MUSHIN already has is charged the upload price once and added", before - after === price && sql(`select count(*) from wp.creator_uploads u join gcp.creators c on c.id = u.creator_id where u.workspace_id = '${ws}' and c.display_name = '${FX.mainName}'`) === "1", `${before}→${after}`);
  // Since 13 Dec the finished dialog offers "See your creators", which closes it and opens Your creators (was "Done").
  await d.getByRole("button", { name: "See your creators" }).click();
  await p.getByRole("button", { name: /^Your creators/ }).click().catch(() => {});
  const mine = p.getByRole("region", { name: "Your creators" });
  await mine.waitFor({ timeout: 15000 });
  // The journey uploads its own creator from the same account first (owner, 1 Dec), so look for this one by name.
  // The card shows the name as text beside a "View Profile" button (card redesign, 13 Dec); it is no longer one button.
  check("UPL-3", "My uploads shows the uploaded creator", (await mine.getByText(FX.mainName, { exact: true }).count()) === 1);
  await shot(p, "upl-ui");
  await p.context().close();
}

// ── SRCH: city filter hidden; the AI reading only on request ──
{
  const p = await pageAs("owner");
  const interpretCalls = [];
  p.on("request", (r) => { if (r.url().includes("/v1/search/interpret")) interpretCalls.push(r.url()); });
  await p.goto(`http://localhost:5173/dashboard`);
  await nav(p, "Search & Discovery");
  const input = p.getByPlaceholder(/Find Pakistani creators/);
  await input.fill("food creators in Lahore");
  await input.press("Enter");
  await p.waitForTimeout(2500);
  check("SRCH-1", "a catalogue search makes no AI call", interpretCalls.length === 0, interpretCalls.length);
  // Owner, 22 Nov: no "Suggest filters with AI" button on the search page.
  check("SRCH-2", "the search page offers no AI filter suggestion", (await p.getByRole("button", { name: "Suggest filters with AI" }).count()) === 0);
  const filters = p.getByRole("button", { name: /Filters/ }).first();
  if (await filters.isVisible().catch(() => false)) {
    await filters.click();
    await p.waitForTimeout(500);
    // Owner master directive 2026-11-03 (Part 2): no City filter in search.
    check("SRCH-3", "the filter panel has no city filter", (await p.getByText("City", { exact: true }).count()) === 0);
    await p.keyboard.press("Escape");
  } else check("SRCH-3", "the filter panel has no city filter", false, "filters button not found");
  const sent = await api("owner", "POST", "/v1/search", { text: "food", filters: { creatorCity: "Karachi" }, confirmedCost: SEARCH_PRICE });
  check("SRCH-4", "the server honours an explicit city filter", sent.status === 200, sent.status);
  await p.context().close();
}

// ── CRD: two users spending the last credits at the same time ──
{
  const bal = (await api("outsider", "GET", "/v1/billing/summary")).json?.balance?.available ?? -1;
  const spendsBefore = Number(sql(`select count(distinct reservation_id) from wp.credit_ledger where workspace_id = '${otherWs}' and kind = 'spend' and action = 'search_existing'`));
  const spentBefore = Number(sql(`select coalesce(-sum(amount), 0) from wp.credit_ledger where workspace_id = '${otherWs}' and kind = 'spend' and action = 'search_existing'`));
  const attempts = await Promise.all(Array.from({ length: 12 }, (_, i) => api("outsider", "POST", "/v1/search", { text: `food ${i}`, filters: {}, confirmedCost: SEARCH_PRICE })));
  const ok = attempts.filter((a) => a.status === 200).length;
  const spendsAfter = Number(sql(`select count(distinct reservation_id) from wp.credit_ledger where workspace_id = '${otherWs}' and kind = 'spend' and action = 'search_existing'`));
  const after = (await api("outsider", "GET", "/v1/billing/summary")).json?.balance?.available ?? -1;
  // A search costs a random 50 to 200 credits since 7 Dec (0127); until 25 Dec this check assumed 50 each (TEST-007).
  const charged = Number(sql(`select coalesce(-sum(amount), 0) from wp.credit_ledger where workspace_id = '${otherWs}' and kind = 'spend' and action = 'search_existing'`)) - spentBefore;
  check("CRD-3", "the balance change equals the ledger charges, each answered search charged once within 50 to the list price", bal - after === charged && charged >= ok * 50 && charged <= ok * SEARCH_PRICE, `${bal} - ${after} = ${bal - after}; ledger ${charged} for ${ok} answered (list price ${SEARCH_PRICE})`);
  // One charge can take credits from two lots (two ledger rows, one reservation): count reservations, not rows (TEST-007,
  // run 10: 6 rows for 5 answered searches, one reservation of 123 paid 26 + 97).
  check("CRD-1", "12 concurrent paid searches never charge more than answered, never twice", spendsAfter - spendsBefore === ok, `${ok} answered, ${spendsAfter - spendsBefore} charges`);
  check("CRD-2", "the balance never goes negative", after >= 0 && bal >= 0, `${bal} → ${after}`);
}

// ── PAY: a workspace on its trial buys a plan through the mock checkout, double-clicking Pay ──
{
  const plans = (await api("outsider", "GET", "/v1/billing/plans")).json?.plans ?? [];
  const plan = plans.find((x) => x.entitlements?.outreachEmailsPerMonth !== 0);
  const before = (await api("outsider", "GET", "/v1/billing/summary")).json;
  if (plan && before?.status !== "active") {
    const p = await pageAs("outsider");
    await p.goto("http://localhost:5173/dashboard");
    await nav(p, "Credits & billing");
    await p.getByRole("button", { name: "Choose a plan" }).last().click();
    await p.getByRole("button", { name: `Choose ${plan.name}` }).click();
    await p.waitForURL(/mock-paddle\/checkout/, { timeout: 20000 });
    await p.getByRole("button", { name: /^Pay / }).dblclick();
    await p.waitForURL(/checkout=success|#\/billing|#\/dashboard/, { timeout: 30000 }).catch(() => {});
    let sub = null;
    for (let i = 0; i < 20; i++) { sub = (await api("outsider", "GET", "/v1/billing/summary")).json; if (sub?.status === "active") break; await new Promise((r) => setTimeout(r, 1000)); }
    const payments = sql(`select count(*) from wp.payments where workspace_id = '${otherWs}'`);
    const grants = sql(`select count(*) from wp.credit_ledger where workspace_id = '${otherWs}' and kind = 'grant' and source_ref like 'monthly:%'`);
    check("PAY-1", "a double-clicked Pay activates the plan once: one payment, one plan credit grant", sub?.status === "active" && payments === "1" && grants === "1", `${sub?.status} payments ${payments} grants ${grants}`);
    check("PAY-2", "the shown balance equals the credit lots", Number(sql(`select coalesce(sum(remaining),0) from wp.credit_lots where workspace_id = '${otherWs}' and (expires_at is null or expires_at > now())`)) === sub.balance.available + sub.balance.reserved);
    await p.context().close();
  } else check("PAY-1", "a plan with outreach email exists and the workspace can buy it", false, JSON.stringify({ plan: plan?.id, status: before?.status }));
}

// ── AUTH: sign-up outcomes through the real page; Supabase Auth's answers are mocked (the local stub has no sign-up) ──
{
  const shapes = {
    fresh: { status: 200, body: { id: "u1", email: "new@shanfoods.pk", identities: [{ id: "i1" }], user_metadata: {} } },
    existingHidden: { status: 200, body: { id: "u2", email: "owner@e2e.test", identities: [], user_metadata: {} } },
    existingError: { status: 422, body: { code: "user_already_exists", error_code: "user_already_exists", msg: "User already registered" } },
    weak: { status: 422, body: { code: "weak_password", error_code: "weak_password", msg: "Password should be at least 6 characters." } },
  };
  const outcome = async (shape, email) => {
    const p = await pageAs(null);
    const sent = [];
    await p.route("**/auth/v1/signup**", async (route) => {
      sent.push(JSON.parse(route.request().postData() ?? "{}").email);
      if (shape === "offline") return route.abort("internetdisconnected");
      const r = shapes[shape];
      await route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.body) });
    });
    await p.goto("http://localhost:5173/signup");
    await p.getByLabel("Full name").fill("Sana Test");
    await p.getByLabel("Work email").fill(email);
    await p.getByLabel("Password").fill("A-long-passphrase-2026");
    await p.getByRole("checkbox").check();
    // The E2E stack uses Cloudflare's test key, so the page loads the real Turnstile script; until it answers, the button
    // says "Verifying security check..." (run 6, 25 Dec: no "Create account" button within 30 s; TEST-006). Wait up to 45 s
    // and, if it is still not there, log what the button says and keep a screenshot, then fail as before.
    const create = p.getByRole("button", { name: /Create account|Start/i }).first();
    if (!(await create.waitFor({ timeout: 45000 }).then(() => true, () => false))) {
      console.log(`SIGNUP-NOT-READY ${shape}: submit button says "${await p.locator('form button[type="submit"]').first().innerText().catch(() => "?")}"`);
      await shot(p, `signup-not-ready-${shape}`);
    }
    await create.click();
    // The sign-up goes out once the inline Turnstile box has its token (7 Dec), which takes a moment.
    for (let i = 0; i < 60 && sent.length === 0; i++) await p.waitForTimeout(250);
    await p.waitForTimeout(1500);
    const text = (await p.locator("body").innerText()).replace(/\s+/g, " ");
    await p.context().close();
    return { text, sent };
  };
  const fresh = await outcome("fresh", "  New@ShanFoods.pk ");
  const hidden = await outcome("existingHidden", "owner@e2e.test");
  const errored = await outcome("existingError", "owner@e2e.test");
  // Owner decision 2026-11-02: an already-registered address is told so (both response shapes), with sign-in and reset.
  const exists = (t) => /This email is already registered/.test(t) && !/Check your inbox at/.test(t) && !/User already registered/.test(t);
  check("AUTH-1", "a new address is asked to verify its email; an already-registered one gets 'already registered', never a false 'account created'", /Check your inbox at new@shanfoods\.pk\. We've sent a confirmation link/.test(fresh.text) && exists(hidden.text) && exists(errored.text), `${fresh.text.slice(0, 80)} | ${hidden.text.slice(0, 80)}`);
  check("AUTH-2", "the address is sent trimmed and lower-cased", fresh.sent[0] === "new@shanfoods.pk", fresh.sent.join(","));
  const weak = await outcome("weak", "weak@shanfoods.pk");
  check("AUTH-3", "a weak password gets a plain message, not the provider's text", /uppercase and a lowercase letter/.test(weak.text) && !/at least 6 characters/.test(weak.text));
  const offline = await outcome("offline", "offline@shanfoods.pk");
  check("AUTH-4", "a lost connection never claims the account was or was not created", /can't tell whether your account was created/.test(offline.text) && !/Check your inbox at/.test(offline.text));
}

writeFileSync(new URL(`breakit-${label}.json`, here), JSON.stringify({ label, results, consoleErrors, serverErrors }, null, 1));
check("HEALTH-1", "no server error (5xx) during the run", serverErrors.length === 0, serverErrors.slice(0, 3).join(" | "));
check("HEALTH-2", "no uncaught page error during the run", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
console.log(JSON.stringify({ label, passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, navRetries }));
if (results.some((r) => !r.ok)) process.exitCode = 1;
await browser.close();
