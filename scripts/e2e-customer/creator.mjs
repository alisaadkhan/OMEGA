/* global process, console, URL, fetch, document, localStorage, sessionStorage, window, getComputedStyle -- Node script; document/storage run inside the browser page */
// Creator portal E2E (Stage 2, CP-4) through the real local UI → API → PostgreSQL (mushin_e2e), after the customer journey.
// A claim link opened signed out keeps the role and the token; the creator accepts the Terms and the Creator Agreement,
// claims instantly with the address MUSHIN wrote to, edits profile, rates, audience and past work, and brands see the
// claimed badge, the claimed-only filter and the creator's published profile. Negative paths: a forwarded link with
// another address is downgraded and logged, other people's claims are not found, staff routes refuse customer tokens.
// Usage: node creator.mjs <run-label>. Nothing is sent anywhere: the stub, the API and the database are local.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

const [label = "run"] = process.argv.slice(2);
const phase = "creator";
const APP = "http://localhost:5173";
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const here = pathToFileURL(join(process.env.E2E_OUT ?? join(tmpdir(), "mushin-e2e"), "/"));
const ids = JSON.parse(readFileSync(new URL("identities.json", here), "utf8"));
const ref = process.env.E2E_SUPABASE_REF;
if (!ref) throw new Error("Set E2E_SUPABASE_REF");
const shots = new URL(`shots/${label}/`, here);
mkdirSync(shots, { recursive: true });
const PSQL = join(process.env.PG_BIN ?? "", process.platform === "win32" ? "psql.exe" : "psql");
const sql = (q) => execFileSync(PSQL, ["-h", "localhost", "-p", process.env.E2E_PG_PORT ?? "54330", "-U", "postgres", "-d", "mushin_e2e", "-Atc", q], { encoding: "utf8" }).trim();
const results = [];
const check = (area, name, ok, detail = "") => {
  results.push({ area, name, ok: Boolean(ok), detail: String(detail).slice(0, 300) });
  console.log(ok ? "PASS" : "FAIL", "|", area, "|", name, detail ? `| ${String(detail).slice(0, 200)}` : "");
};
const api = async (who, method, path, body) => {
  const headers = { authorization: `Bearer ${ids[who].token}`, ...(body ? { "content-type": "application/json" } : {}), ...(method !== "GET" ? { "idempotency-key": randomUUID() } : {}) };
  const r = await fetch(`http://localhost:4000${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const session = (who) => ({ access_token: ids[who].token, token_type: "bearer", expires_in: ids[who].exp - Math.floor(Date.now() / 1000), expires_at: ids[who].exp, refresh_token: "e2e-local",
  user: { id: ids[who].sub, aud: "authenticated", role: "authenticated", email: ids[who].email, user_metadata: { full_name: ids[who].name, ...ids[who].meta }, app_metadata: {}, email_confirmed_at: new Date().toISOString(), created_at: new Date().toISOString() } });
const sha256Hex = (v) => createHash("sha256").update(v.trim().toLowerCase()).digest("hex");
/** A claim link the way issueClaimLink makes one: 32 random bytes, only the SHA-256 stored, tied to the address written to. */
function claimLink(handle, recipient) {
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token, "utf8").digest("hex");
  sql(`insert into creator.claim_tokens (token_hash, profile_id, email_hash) select decode('${hash}', 'hex'), id, '${sha256Hex(recipient)}' from gcp.creator_profiles where handle = '${handle}'`);
  return token;
}
async function axeFindings(p) {
  await p.waitForTimeout(900);
  if (!(await p.evaluate(() => typeof globalThis.axe !== "undefined"))) await p.addScriptTag({ content: AXE });
  return p.evaluate(async () => {
    const r = await globalThis.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"] } });
    return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.html.replace(/\s+/g, " ").slice(0, 120)).join(" ; ")}`);
  });
}
/** Nothing ends past the screen edge, except inside a deliberate horizontal scroller (the portal's top menu on a phone). */
const widthOffenders = (p) => p.evaluate(() => {
  const w = window.innerWidth;
  const out = document.documentElement.scrollWidth > w + 1 ? [`document ${document.documentElement.scrollWidth}px`] : [];
  const inScroller = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const ox = getComputedStyle(a).overflowX; if (ox !== "visible") return true; } return false; };
  for (const e of document.querySelectorAll("body *")) {
    const b = e.getBoundingClientRect();
    if (b.width && b.height && b.right > w + 1 && getComputedStyle(e).visibility !== "hidden" && !inScroller(e)) out.push(`${e.tagName.toLowerCase()} "${(e.textContent || "").trim().slice(0, 30)}"`);
    if (out.length >= 4) break;
  }
  return out;
});
const shot = (p, n) => p.screenshot({ path: decodeURIComponent(new URL(`${n}.png`, shots).pathname).replace(/^\/([A-Z]:)/, "$1") }).catch(() => {});

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: false, args: ["--headless=new"] });
const consoleErrors = [];
const serverErrors = [];
async function pageAs(who, viewport = { width: 1440, height: 950 }) {
  const ctx = await browser.newContext({ viewport, ...(viewport.width < 600 ? { isMobile: true, hasTouch: true } : {}) });
  if (who) await ctx.addInitScript(([k, v, a, b]) => { localStorage.setItem(k, v); localStorage.setItem(a, "1"); localStorage.setItem(b, "1"); }, [`sb-${ref}-auth-token`, JSON.stringify(session(who)), `mushin.welcomeDismissed.${ids[who].sub}`, `mushin.onboarded.${ids[who].sub}`]);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => consoleErrors.push(`${who}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|status of 4\d\d|AuthApiError|Invalid Refresh Token/.test(m.text())) consoleErrors.push(`${who}: ${m.text()}`); });
  p.on("response", (r) => { if (r.status() >= 500 && r.url().includes(":4000")) serverErrors.push(`${r.status()} ${r.url()}`); });
  return p;
}
// Redesign (31 Dec): four top sections (Home, Media Kit, Deals & Messages, Payouts), Media Kit tabs, Settings in the
// account menu, and a menu button on a phone. The old page names stay as the test's words for where it goes.
const PAGES = {
  Overview: ["Home", /^Welcome back/], Profile: ["Media Kit", "Media Kit & Prices", "Profile & Prices"], Rates: ["Media Kit", "Media Kit & Prices", "Profile & Prices"],
  Audience: ["Media Kit", "Media Kit & Prices", "Audience"], "Past work": ["Media Kit", "Media Kit & Prices", "Past work & Reviews"],
  Messages: ["Deals & Messages", "Deals & Messages"], Settings: ["Settings", "Account Settings & Notifications"],
};
const portalNav = (p, name) => p.getByRole("navigation", { name: "Creator portal" }).getByRole("button", { name, exact: true });
async function go(p, name) {
  const [section, heading, tab] = PAGES[name];
  if (await p.getByRole("button", { name: "Open menu" }).isVisible()) {
    await p.getByRole("button", { name: "Open menu" }).click();
    await p.getByRole("navigation", { name: "Creator portal menu" }).getByRole("button", { name: section, exact: true }).click();
  } else if (section === "Settings") {
    await p.getByRole("button", { name: /account menu$/ }).click();
    await p.getByRole("menuitem", { name: "Settings" }).click();
  } else await portalNav(p, section).click();
  await p.getByRole("heading", { level: 1, name: heading }).waitFor({ timeout: 15000 });
  if (tab) await p.getByRole("tab", { name: tab, exact: true }).click();
}
const visible = (locator) => locator.first().waitFor({ timeout: 15000 }).then(() => true, () => false);
const done = async (p, text) => p.getByText(text, { exact: true }).first().waitFor({ timeout: 15000 }).then(() => true, () => false);

const profile = sql("select p.id || '|' || p.creator_id from gcp.creator_profiles p where p.handle = 'fxchaicorner' and p.platform = 'instagram'").split("|");
const [profileId, creatorId] = profile;
check("setup", "the synthetic creator fxchaicorner is in the catalogue", Boolean(profileId && creatorId), profile.join("|"));
const token = claimLink("fxchaicorner", ids.creator.email);
// The identity row only: /v1/account, never a brand route (one role per account, 30 Dec: /v1/me would open a brand workspace).
for (const who of ["creator", "forwarded"]) await api(who, "GET", "/v1/account");

// ── 1. A claim link opened signed out: sign-up as a creator, the token out of the address and kept for this tab ──
const p = await pageAs(null);
try {
  await p.goto(`${APP}/creator/claim?t=${token}`);
  await p.getByRole("heading", { name: "Join MUSHIN as a creator" }).waitFor({ timeout: 30000 });
  const creatorRadio = p.getByRole("radio", { name: "I'm a creator" });
  check("signup", "a claim link opened signed out goes to sign-up with “I'm a creator” chosen", (await creatorRadio.getAttribute("aria-checked")) === "true");
  check("security", "the claim token is taken out of the address and kept only for this tab", !p.url().includes(token) && (await p.evaluate(() => sessionStorage.getItem("mushin.claimToken"))) === token, p.url());
  await creatorRadio.focus();
  await p.keyboard.press("ArrowLeft");
  const brandByKeys = await p.getByRole("heading", { name: "Create your account" }).isVisible().catch(() => false) && (await p.getByRole("radio", { name: "I'm a brand" }).getAttribute("aria-checked")) === "true";
  await p.keyboard.press("ArrowRight");
  check("a11y", "the Brand / Creator switch works with the arrow keys and changes the page title", brandByKeys && await p.getByRole("heading", { name: "Join MUSHIN as a creator" }).isVisible());
  const f = await axeFindings(p);
  check("a11y", "creator sign-up: no serious or critical WCAG 2.2 A/AA issues", f.length === 0, f.join(" | "));
  await p.goto(`${APP}/login`);
  // Owner, 31 Dec: sign-in offers "I'm a brand / I'm a creator" again, as a preference only; the server's roles decide.
  check("signup", "sign-in offers the brand / creator choice", await visible(p.getByText(/Brand and creator accounts each open their own dashboard/)) && await visible(p.getByRole("radiogroup", { name: "I am signing in as" }).getByRole("radio", { name: "I'm a creator" })));

  // ── 2. Signed in: Terms, Creator Agreement, then the instant claim with the address MUSHIN wrote to ──
  await p.evaluate(([k, v]) => localStorage.setItem(k, v), [`sb-${ref}-auth-token`, JSON.stringify(session("creator"))]);
  await p.goto(`${APP}/creator/claim`);
  const gate = p.getByRole("dialog", { name: "Before you continue" });
  await gate.waitFor({ timeout: 30000 });
  check("legal", "the creator portal asks for MUSHIN's Terms first, like the brand dashboard", await gate.getByRole("button", { name: "Accept and continue" }).isDisabled());
  await gate.getByRole("checkbox").check();
  await gate.getByRole("button", { name: "Accept and continue" }).click();
  await gate.waitFor({ state: "detached", timeout: 15000 });
  await p.getByRole("heading", { name: "Welcome to MUSHIN for creators" }).waitFor({ timeout: 15000 });
  const accept = p.getByRole("button", { name: "Accept and continue" });
  const blocked = await accept.isDisabled();
  await p.getByLabel("I have read and accept the Creator Agreement.").check();
  await accept.click();
  await p.getByRole("button", { name: "Claim this profile" }).waitFor({ timeout: 15000 });
  check("onboarding", "the Creator Agreement must be ticked; its version is recorded", blocked && sql(`select agreement_version is not null from creator.accounts where user_id = '${ids.creator.sub}'`) === "t");
  const page = await p.locator("main").innerText();
  check("claim", "the claim page shows the profile and that the sign-in address matches the outreach", page.includes("@fxchaicorner") && page.includes("You are signed in with the address MUSHIN wrote to"), page.slice(0, 200));
  const fc = await axeFindings(p);
  check("a11y", "claim page: no serious or critical WCAG 2.2 A/AA issues", fc.length === 0, fc.join(" | "));
  await p.getByRole("button", { name: "Claim this profile" }).click();
  await p.getByRole("button", { name: "Open my portal" }).waitFor({ timeout: 15000 });
  const claimRow = sql(`select c.state || '|' || c.method || '|' || (t.used_at is not null) from creator.claims c join creator.accounts a on a.id = c.account_id join creator.claim_tokens t on t.profile_id = c.profile_id where a.user_id = '${ids.creator.sub}' and c.profile_id = '${profileId}'`);
  check("claim", "claiming with the matching address verifies at once (Tier 1) and uses the link", claimRow === "verified_anchor|tier1_email|true", claimRow);
  check("security", "the token is dropped from the tab once used", (await p.evaluate(() => sessionStorage.getItem("mushin.claimToken"))) === null);
  await p.getByRole("button", { name: "Open my portal" }).click();
  await p.getByRole("heading", { level: 1, name: /^Welcome back/ }).waitFor({ timeout: 15000 });
  await p.getByText("@fxchaicorner").first().waitFor({ timeout: 15000 }).catch(() => {});
  const overview = await p.locator("main").innerText();
  // Home (redesign, 31 Dec): the account is listed as confirmed, with the balances; completeness lives on the Media Kit.
  check("portal", "Home shows the account as confirmed, with the balances", /@fxchaicorner/.test(overview) && /Confirmed/.test(overview) && /Balances/.test(overview), overview.slice(0, 200));
  const again = await api("creator", "POST", "/v1/creator/claims", { token, relationship: "owner" });
  check("security", "a used claim link cannot be used again", again.status >= 400 && again.status < 500, again.status);

  // ── 3. Portal edits: profile (contact details hidden), rates, audience, past work, availability ──
  await go(p, "Profile");
  check("portal", "locked fields are explained on the profile page", await visible(p.getByText(/cannot be edited here/)));
  await p.getByLabel("Bio").fill("Chai spots across Karachi. WhatsApp me on 0300 1234567 or chai.corner@gmail.com for collabs");
  const lang = p.getByLabel(/^Languages/);
  await lang.fill("Urdu");
  await lang.press("Enter");
  await p.getByRole("button", { name: "Save profile" }).click();
  const published = await done(p, "Saved and published.");
  const bio = sql(`select bio from creator.public_profiles where creator_id = '${creatorId}'`);
  check("portal", "a verified creator's profile is published with contact details hidden", published && bio.includes("Chai spots") && !bio.includes("1234567") && !bio.includes("@gmail.com"), bio);
  check("conduct", "the hidden contact details are logged for staff review (masked excerpt only)", sql(`select count(*) from platform.leakage_events where user_id = '${ids.creator.sub}' and context = 'creator_bio' and masked_excerpt not like '%1234567%'`) === "1");
  check("portal", "languages are saved with the profile", sql(`select array_to_string(languages, ',') from creator.public_profiles where creator_id = '${creatorId}'`) === "Urdu");

  await go(p, "Rates");
  await p.getByLabel("Service").first().fill("Instagram reel");
  await p.getByLabel("Price (Rs.)").first().fill("40000");
  await p.getByRole("button", { name: "Save rates" }).click();
  check("portal", "the creator saves a rate card", (await done(p, "Rates saved.")) && sql(`select tiers->0->>'service' || '|' || (tiers->0->>'amount') from creator.rate_cards where creator_id = '${creatorId}'`) === "Instagram reel|40000");

  await go(p, "Audience");
  await p.getByRole("button", { name: "+ Add a row" }).first().click();
  await p.getByLabel("Countries 1 name").fill("Pakistan");
  await p.getByLabel("Countries 1 percent").fill("85");
  await p.getByRole("button", { name: "Save audience" }).click();
  await p.getByText("Reported by you").first().waitFor({ timeout: 15000 }).catch(() => {});
  check("portal", "self-reported audience is saved as self-reported", sql(`select status || '|' || (breakdown->'countries'->0->>'label') from creator.demographics where profile_id = '${profileId}'`) === "self_reported|Pakistan");

  await go(p, "Past work");
  await p.getByRole("button", { name: "Add work" }).click();
  await p.getByLabel("Title").fill("Eid chai campaign (fixture)");
  await p.getByLabel("Link (https://)").fill("https://www.instagram.com/p/fixturechai1");
  await p.getByRole("button", { name: "Save past work" }).click();
  check("portal", "past work is saved", (await done(p, "Past work saved.")) && sql(`select count(*) from creator.portfolio_items p join creator.accounts a on a.id = p.account_id where a.user_id = '${ids.creator.sub}'`) === "1");

  await go(p, "Messages");
  check("portal", "Deals & Messages opens for a verified creator (no brand has written yet)", await visible(p.getByText(/^No deals or messages yet\./)));

  await go(p, "Settings");
  await p.getByRole("radio", { name: "Busy for now" }).click();
  await p.waitForFunction(() => document.querySelector('[role="radio"][aria-checked="true"]')?.textContent === "Busy for now", null, { timeout: 10000 }).catch(() => {});
  check("portal", "availability is saved", sql(`select availability from creator.accounts where user_id = '${ids.creator.sub}'`) === "busy");
  await p.getByRole("button", { name: "Request deletion" }).click();
  const dialog = p.getByRole("dialog", { name: "Delete your creator account?" });
  await dialog.waitFor({ timeout: 10000 });
  const focusInside = await p.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
  await p.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  check("a11y", "the deletion dialog takes focus and Escape closes it without deleting", focusInside && !(await dialog.isVisible()) && sql(`select deletion_requested_at is null from creator.accounts where user_id = '${ids.creator.sub}'`) === "t");

  for (const name of ["Overview", "Profile", "Rates", "Audience", "Past work", "Messages", "Settings"]) {
    await go(p, name);
    const found = await axeFindings(p);
    check("a11y", `creator portal › ${name}: no serious or critical WCAG 2.2 A/AA issues`, found.length === 0, found.join(" | "));
  }
} catch (err) {
  await shot(p, "creator-FAILED");
  check("portal", "the creator journey ran to the end", false, err instanceof Error ? err.message.split("\n")[0] : String(err));
}
await p.context().close();

// ── 4. A 375 px phone: the portal fits and every page is reachable from the top menu ──
{
  const m = await pageAs("creator", { width: 375, height: 812 });
  try {
    await m.goto(`${APP}/creator`);
    await m.getByRole("heading", { level: 1, name: /^Welcome back/ }).waitFor({ timeout: 30000 });
    check("phone", "creator Overview fits a 375 px screen", (await widthOffenders(m)).length === 0, (await widthOffenders(m)).join(" | "));
    const unreachable = [];
    for (const name of ["Profile", "Rates", "Audience", "Past work", "Messages", "Settings"]) {
      try { await go(m, name); } catch { unreachable.push(name); continue; }
      const off = await widthOffenders(m);
      if (off.length) unreachable.push(`${name}: ${off.join(", ")}`);
    }
    check("phone", "every creator page is reachable and fits at 375 px", unreachable.length === 0, unreachable.join(" | "));
    await shot(m, "creator-phone");
    // 1 Jan: a 429 reads as a calm amber box with a live countdown, the button waits it out, nothing typed is lost.
    await go(m, "Profile");
    const draft = "Rate limit draft: keep me";
    await m.getByLabel("Bio").fill(draft);
    await m.route("**/api/v1/creator/profile", (r) => r.request().method() === "PUT"
      ? r.fulfill({ status: 429, headers: { "content-type": "application/json", "retry-after": "30" }, body: JSON.stringify({ error: { code: "RATE_LIMITED", message: "Too many requests. Please slow down.", requestId: "e2e-429", details: { retryAfterSeconds: 30 } } }) })
      : r.continue());
    await m.getByRole("button", { name: "Save profile" }).click();
    const note = m.getByTestId("rate-limit-note").first();
    await note.waitFor({ timeout: 10000 }).catch(() => {});
    const noteText = await note.innerText().catch(() => "");
    const saveOff = await m.getByRole("button", { name: "Save profile" }).isDisabled().catch(() => false);
    check("errors", "a 429 on a creator save shows the amber countdown box, disables Save and keeps the typed bio (375 px)",
      /Too many tries right now\. Please wait \d+s and try again\./.test(noteText) && !/429|slow down|Too Many Requests/i.test(noteText) && saveOff && (await m.getByLabel("Bio").inputValue()) === draft, noteText);
    await m.unroute("**/api/v1/creator/profile");
  } catch (err) {
    check("phone", "the phone check ran", false, err instanceof Error ? err.message.split("\n")[0] : String(err));
  }
  await m.context().close();
}

// ── 5. Brand side: the published profile, the claimed badge and the claimed-only filter ──
const market = await api("owner", "GET", `/v1/creators/${creatorId}/marketplace`);
const mk = market.json?.data ?? market.json;
check("brand", "a brand reads the creator's published profile: claimed, bio masked, rate card, self-reported audience, past work",
  market.status === 200 && mk?.claimed === true && !String(mk?.creatorProvided?.bio).includes("1234567") && mk?.rateCard?.[0]?.service === "Instagram reel" && mk?.demographics?.[0]?.status === "self_reported" && mk?.portfolio?.length === 1 && mk?.reviews?.length === 0,
  `${market.status} ${JSON.stringify(mk).slice(0, 160)}`);
const price = Number(sql("select credits from platform.credit_action_costs where action = 'search_existing'"));
const ownerWs = sql(`select workspace_id from wp.workspace_members where user_id = '${ids.owner.sub}'`);
sql(`with lot as (insert into wp.credit_lots (workspace_id, source, amount, remaining, expires_at) values ('${ownerWs}', 'adjustment', 1000, 1000, now() + interval '30 days') returning id)
     insert into wp.credit_ledger (workspace_id, amount, kind, lot_id, source_ref, note) select '${ownerWs}', 1000, 'grant', id, 'e2e-creator-${label}', 'E2E creator-phase credits (test fixture)' from lot`);
const claimedOnly = await api("owner", "POST", "/v1/search", { text: "food", filters: { claimedOnly: true }, confirmedCost: price });
const found = claimedOnly.json?.results ?? claimedOnly.json?.data?.results ?? [];
check("brand", "the claimed-only filter returns only claimed creators, marked claimed", claimedOnly.status === 200 && found.length >= 1 && found.every((c) => c.claimed === true) && found.some((c) => c.handle === "fxchaicorner"), `${claimedOnly.status} ${found.map((c) => c.handle).join(",")}`);
{
  const b = await pageAs("owner");
  try {
    await b.goto(`${APP}/dashboard`);
    await b.getByRole("heading", { name: /Welcome back/ }).waitFor({ timeout: 30000 });
    await b.getByRole("button", { name: "Search", exact: true }).first().click();
    const input = b.getByPlaceholder(/Find Pakistani creators/);
    await b.waitForFunction(() => { const x = [...document.querySelectorAll("button")].find((y) => /Search Existing Creators/.test(y.textContent ?? "")); return !!x && !x.disabled; }, null, { timeout: 15000 });
    await input.fill("food");
    await input.press("Enter");
    await b.getByText("@fxchaicorner").first().waitFor({ timeout: 30000 });
    const card = b.locator("article, li, div").filter({ hasText: "@fxchaicorner" }).filter({ hasText: "Confirmed" });
    check("brand", "the search card shows “Confirmed”", (await card.count()) > 0);
    await b.getByText("@fxchaicorner").first().click();
    const panel = b.getByRole("dialog", { name: "Creator profile" });
    await panel.waitFor({ timeout: 15000 });
    const own = panel.getByRole("region", { name: "Creator profile details" });
    await own.waitFor({ timeout: 15000 });
    // innerText follows CSS text-transform (the section headings are uppercase), so the checks ignore case.
    // Tabs (Discovery redesign, 31 Dec): read every section, one tab at a time.
    let t = "";
    for (const tab of ["Evaluation", "Audience", "Packages & Work", "Reviews"]) {
      await own.getByRole("tab", tab === "Reviews" ? { name: /^Reviews \(\d+\)$/ } : { name: tab, exact: true }).click();
      t += `\n${await own.innerText()}`;
    }
    check("brand", "the profile panel shows the creator's own words, rate card and audience labelled self-reported", /confirmed by the creator/i.test(t) && t.includes("Chai spots") && !t.includes("1234567") && /rate card, set by the creator/i.test(t) && /self-reported by the creator/i.test(t) && /Reviews:\s*New/i.test(t), t.slice(0, 200));
    const fa = await axeFindings(b);
    check("a11y", "brand profile panel with the creator's section: no serious or critical WCAG 2.2 A/AA issues", fa.length === 0, fa.join(" | "));
    for (let i = 0; i < 2; i++) await b.keyboard.press("Escape");
    await b.getByText("@fxfoodlahore").first().click();
    const other = b.getByRole("dialog", { name: "Creator profile" }).getByRole("region", { name: "Creator profile details" });
    check("brand", "an unclaimed creator's panel says it is not yet claimed", await visible(other.getByText("Not yet claimed by the creator")));
    // 31 Dec: every profile has the four tabs; an unclaimed one says plainly what is missing.
    await other.getByRole("tab", { name: "Audience", exact: true }).click();
    check("brand", "an unclaimed creator's profile has the tabs, with an honest empty Audience tab", (await other.getByRole("tab").count()) === 4 && await visible(other.getByText(/Audience details not added yet/)));
  } catch (err) {
    await shot(b, "brand-FAILED");
    check("brand", "the brand-side check ran", false, err instanceof Error ? err.message.split("\n")[0] : String(err));
  }
  await b.context().close();
}

// ── 6. Negative paths ──
await api("forwarded", "POST", "/v1/creator/account", { agreementVersion: sql(`select agreement_version from creator.accounts where user_id = '${ids.creator.sub}'`) });
const fwdToken = claimLink("fxlahorebridal", "fxlahorebridal@e2e-fixtures.mushiniq.com");
const fwdPreview = await api("forwarded", "POST", "/v1/creator/claim-links/preview", { token: fwdToken });
const fwd = await api("forwarded", "POST", "/v1/creator/claims", { token: fwdToken, relationship: "owner" });
const fwdState = sql(`select c.state from creator.claims c join creator.accounts a on a.id = c.account_id where a.user_id = '${ids.forwarded.sub}'`);
const logged = sql(`select count(*) || '|' || bool_and(delivery = 'logged_only') from creator.security_events where kind = 'claim_email_mismatch' and recipient_hash = '${sha256Hex("fxlahorebridal@e2e-fixtures.mushiniq.com")}'`);
check("security", "a forwarded link opened with another address is not verified, and the real address's notice is logged only",
  (fwdPreview.json?.emailMatch ?? fwdPreview.json?.data?.emailMatch) === "mismatch" && fwd.status < 300 && fwdState !== "verified_anchor" && logged.startsWith("1|t"), `${fwd.status} ${fwdState} ${logged}`);
const creatorClaim = sql(`select c.id from creator.claims c join creator.accounts a on a.id = c.account_id where a.user_id = '${ids.creator.sub}'`);
const peek = await api("forwarded", "GET", `/v1/creator/claims/${creatorClaim}`);
check("security", "another person cannot read a creator's claim (not found)", peek.status === 404, peek.status);
const noAccount = await api("outsider", "PUT", "/v1/creator/profile", { bio: "hello" });
check("security", "someone without a creator account cannot write a creator profile", noAccount.status >= 400 && noAccount.status < 500, noAccount.status);
const locked = await api("creator", "PUT", "/v1/creator/profile", { bio: "x", followers: 9_000_000 });
check("security", "measured fields cannot be sent with a profile edit (400)", locked.status === 400, locked.status);
const staffRoute = await api("creator", "GET", "/admin/v1/creator-claims?filter=pending_review");
check("security", "a customer token cannot open the staff claims queue", staffRoute.status === 401 || staffRoute.status === 403, staffRoute.status);
// Signed up as a creator, then signed in on a fresh device (31 Dec): nothing in this browser says "creator", only the
// account's own sign-up flag. The brand side opens nothing, and the brand dashboard address leads to creator set-up.
const flaggedMe = await api("intended", "GET", "/v1/me");
check("signup-flag", "a creator sign-up on a fresh device: /v1/me opens no brand workspace (403 creator_signup_pending)", flaggedMe.status === 403 && flaggedMe.json?.error?.details?.reason === "creator_signup_pending", flaggedMe.status);
{
  const q = await pageAs("intended");
  try {
    await q.goto(`${APP}/dashboard`);
    const moved = await q.waitForURL(/\/creator(\/|\?|$)/, { timeout: 15000 }).then(() => true, () => false);
    await q.waitForTimeout(1500);
    const shown = await q.locator("[role=alert], [data-sonner-toast]").allInnerTexts();
    check("signup-flag", "opening the brand dashboard goes straight to creator set-up, with no error message", moved && shown.length === 0, `${q.url()} ${shown.join(" | ")}`);
    await shot(q, "signup-flag-creator-setup");
  } finally {
    await q.context().close();
  }
  check("signup-flag", "no brand workspace was opened for the flagged account", sql(`select count(*) from wp.workspace_members where user_id = '${ids.intended.sub}'`) === "0");
  const made = await api("intended", "POST", "/v1/creator/account", { agreementVersion: sql(`select agreement_version from creator.accounts where user_id = '${ids.creator.sub}'`) });
  const after = await api("intended", "GET", "/v1/me");
  check("signup-flag", "the flag grants nothing: creator set-up is its own step, and then the brand side stays closed", made.status === 201 && after.status === 403 && after.json?.error?.details?.reason === "brand_not_enabled", `${made.status} ${after.status}`);
}
const unverified = await api("unverified", "GET", "/v1/creator/studio");
check("security", "an account with an unconfirmed email is served nothing by the creator portal", unverified.status === 401 || unverified.status === 403, unverified.status);

check("health", "no console errors in the creator pages", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
check("health", "no 5xx responses from the API", serverErrors.length === 0, serverErrors.slice(0, 3).join(" | "));
await browser.close();
const passed = results.filter((r) => r.ok).length;
appendFileSync(new URL("results.jsonl", here), `${JSON.stringify({ label, phase, at: new Date().toISOString(), passed, failed: results.length - passed, results })}\n`);
console.log(JSON.stringify({ label, phase, passed, failed: results.length - passed }));
if (passed < results.length) process.exitCode = 1;
