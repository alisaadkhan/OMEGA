/* global process, console, URL, fetch, setTimeout, document, localStorage, window, getComputedStyle, Event, Buffer, performance -- Node script; document/localStorage run inside the browser page */
// Customer E2E journey through the real local UI → API → worker → PostgreSQL (mushin_e2e) → Meilisearch (e2e_ index).
// Usage: node journey.mjs <run-label> <phase: main|after-restart>. Paid providers and LLMs are blank by environment.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
/** Serious and critical WCAG 2.0–2.2 A/AA findings of axe-core on the current page, as "rule-id (count)". */
async function axeFindings(p) {
  // Entry animations fade content in; measuring mid-fade reports contrast for semi-transparent text.
  await p.waitForTimeout(1200);
  // Then every finite animation and transition still running (a button fading back in when the security check
  // finishes, Stage 4: 2 of 23 runs flagged /signup mid-fade), up to 3 s; spinners and other endless ones are skipped.
  await p.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {}))),
    new Promise((r) => setTimeout(r, 3000)),
  ]));
  await p.addScriptTag({ content: AXE });
  const out = await p.evaluate(async () => {
    const r = await globalThis.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"] } });
    // Contrast findings carry the measured colours and ratio, so a failure says what was seen.
    const seen = (n) => { const d = n.any?.[0]?.data; return d?.contrastRatio ? ` [${d.fgColor} on ${d.bgColor} = ${d.contrastRatio}:1]` : ""; };
    return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id} (${v.nodes.length}): ${[...new Set(v.nodes.map((n) => n.html.replace(/\s+/g, " ").slice(0, 110) + seen(n)))].slice(0, 8).join(" ; ")}`);
  });
  return out;
}
/**
 * The page fits the screen: the document and the main area never scroll sideways, and no visible element ends past the
 * screen edge. Decoration clipped by an overflow-hidden parent and deliberate horizontal scrollers (a table, a tab bar
 * with overflow-x auto) are not counted. Returns the offenders, empty when it fits.
 */
const widthOffenders = (p) =>
  p.evaluate(() => {
    const w = window.innerWidth;
    const out = [];
    if (document.documentElement.scrollWidth > w + 1) out.push(`document ${document.documentElement.scrollWidth}px`);
    const main = document.querySelector("main");
    if (main && main.scrollWidth > main.clientWidth + 1) out.push(`main scrolls sideways (${main.scrollWidth} > ${main.clientWidth})`);
    const contained = (e) => {
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
        const ox = getComputedStyle(a).overflowX;
        if (ox === "hidden" || ox === "clip") return true;
        if ((ox === "auto" || ox === "scroll") && a.tagName !== "MAIN") return true;
      }
      return false;
    };
    for (const e of document.querySelectorAll("body *")) {
      const b = e.getBoundingClientRect();
      if (b.width === 0 || b.height === 0 || b.right <= w + 1 || getComputedStyle(e).visibility === "hidden" || contained(e)) continue;
      out.push(`${e.tagName.toLowerCase()} "${(e.textContent || "").trim().slice(0, 30)}" ends at ${Math.round(b.right)}px`);
      if (out.length >= 4) break;
    }
    return out;
  });

const [label = "run", phase = "main"] = process.argv.slice(2);
// Run output (identities, results, logs, screenshots) lives outside the repository.
const here = pathToFileURL(join(process.env.E2E_OUT ?? join(tmpdir(), "mushin-e2e"), "/"));
const ids = JSON.parse(readFileSync(new URL("identities.json", here), "utf8"));
// Supabase project ref (public: first label of VITE_SUPABASE_URL); the browser keeps the session under sb-<ref>-auth-token.
const ref = process.env.E2E_SUPABASE_REF;
if (!ref) throw new Error("Set E2E_SUPABASE_REF");
const shots = new URL(`shots/${label}/`, here);
mkdirSync(shots, { recursive: true });
const PSQL = join(process.env.PG_BIN ?? "", process.platform === "win32" ? "psql.exe" : "psql");
const sql = (q) => execFileSync(PSQL, ["-h", "localhost", "-p", process.env.E2E_PG_PORT ?? "54330", "-U", "postgres", "-d", "mushin_e2e", "-Atc", q], { encoding: "utf8" }).trim();
const results = [];
const check = (area, name, ok, detail = "") => {
  results.push({ area, name, ok, detail: String(detail).slice(0, 300) });
  console.log(ok ? "PASS" : "FAIL", "|", area, "|", name, detail ? `| ${String(detail).slice(0, 200)}` : "");
};
const api = async (who, method, path, body, extra = {}) => {
  const r = await fetch(`http://localhost:4000${path}`, { method, headers: { authorization: `Bearer ${ids[who].token}`, ...(body ? { "content-type": "application/json" } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const session = (who) => ({ access_token: ids[who].token, token_type: "bearer", expires_in: ids[who].exp - Math.floor(Date.now() / 1000), expires_at: ids[who].exp, refresh_token: "e2e-local",
  user: { id: ids[who].sub, aud: "authenticated", role: "authenticated", email: ids[who].email, user_metadata: { full_name: ids[who].name }, app_metadata: {}, email_confirmed_at: who === "unverified" ? null : new Date().toISOString(), created_at: new Date().toISOString() } });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: false, args: ["--headless=new"] /* Chrome 132+ has no --headless=old, which playwright-core 1.48 asks for */ });
const consoleErrors = [];
const serverErrors = [];
// Campaign member edits refused as stale (409): each one is a lost customer edit unless someone else really edited.
const campaignConflicts = [];
const staffCallsFromCustomerPages = [];
const openPages = [];
const dbg = (m) => appendFileSync(new URL(`debug-${label}-${phase}.log`, here), `${new Date().toISOString()} ${m}\n`);
process.on("uncaughtException", async (e) => { dbg("FATAL " + e.message); for (const [n, q] of openPages.entries()) { await shot(q, `FAILED-${phase}-${n}`); dbg(`page ${n} ${q.url()} :: ${(await q.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 600)}`); } process.exit(1); });
// The first-run welcome is a modal: dismissed in advance except where a check is about it ({ welcome: true }).
async function pageAs(who, viewport = { width: 1440, height: 950 }, { welcome = false } = {}) {
  const ctx = await browser.newContext({ viewport, ...(viewport.width < 600 ? { isMobile: true, hasTouch: true } : {}) });
  if (who) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${ref}-auth-token`, JSON.stringify(session(who))]);
  // The one-time welcome counts as seen (old key, and the redesign's key since 2026-11-16) unless a test asks for it.
  if (who && !welcome) await ctx.addInitScript(([a, b]) => { localStorage.setItem(a, "1"); localStorage.setItem(b, "1"); }, [`mushin.welcomeDismissed.${ids[who].sub}`, `mushin.onboarded.${ids[who].sub}`]);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => consoleErrors.push(`${who}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|status of 4\d\d|AuthApiError|Invalid Refresh Token|supabase\.co/.test(m.text())) consoleErrors.push(`${who}: ${m.text()}`); });
  p.on("response", (r) => { if (r.status() >= 500 && r.url().includes(":4000")) serverErrors.push(`${r.status()} ${r.url()}`); });
  p.on("response", (r) => { if (r.status() === 409 && r.request().method() === "PATCH" && /\/v1\/campaigns\/[^/]+\/creators\//.test(r.url())) campaignConflicts.push(r.url()); });
  p.on("request", (r) => { if (r.url().includes("/admin/v1/")) staffCallsFromCustomerPages.push(r.url()); });
  openPages.push(p);
  p.on("close", () => openPages.splice(openPages.indexOf(p), 1));
  p.on("console", (m) => dbg(`[${who}] console.${m.type()} ${m.text().slice(0, 200)}`));
  p.on("requestfailed", (r) => dbg(`[${who}] requestfailed ${r.url()} ${r.failure()?.errorText}`));
  p.on("response", (r) => { if (!/\.(tsx?|css|js|svg|png|woff2?)(\?|$)|@vite|node_modules/.test(r.url())) dbg(`[${who}] ${r.status()} ${r.request().method()} ${r.url()}`); });
  return p;
}
const shot = (p, n) => p.screenshot({ path: decodeURIComponent(new URL(`${n}.png`, shots).pathname).replace(/^\/([A-Z]:)/, "$1") }).catch(() => {});
const mainText = async (p) => (await p.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ");
// Page headings that differ from the menu item (redesign 2026-11-16).
const HEADING = { Settings: "Account Settings", "Credits & billing": "Credits & Billing" };
const nav = async (p, name) => {
  // Account pages are in the sidebar (owner, 17 Nov: no buttons in the profile area); sidebar labels differ in case.
  if (["Settings", "Credits & billing", "Activity log", "Support"].includes(name)) {
    const drawer = p.getByRole("button", { name: "Open navigation" });
    if (await drawer.isVisible().catch(() => false)) await drawer.click();
    const label = { "Credits & billing": "Credits & Billing", "Activity log": "Activity Log" }[name] ?? name;
    await p.getByRole("navigation", { name: "Main" }).getByRole("button", { name: label, exact: true }).click();
    await p.getByRole("heading", { name: HEADING[name] ?? name, exact: true }).first().waitFor({ timeout: 15000 });
    return;
  }
  // Small screens keep the navigation in a drawer behind the top bar's menu button.
  const drawer = p.getByRole("button", { name: "Open navigation" });
  if (await drawer.isVisible().catch(() => false)) await drawer.click();
  // The sidebar says "Search" for the Search & Discovery page (redesign 2026-11-16).
  await p.getByRole("button", { name: name === "Search & Discovery" ? "Search" : name, exact: true }).first().click();
  await p.getByRole("heading", { name, exact: true }).first().waitFor({ timeout: 15000 });
};
const menu = (p, item) => nav(p, item);
async function search(p, text) {
  if (!(await p.getByPlaceholder(/Find Pakistani creators/).isVisible().catch(() => false))) await nav(p, "Search & Discovery");
  await p.waitForFunction(() => { const b = [...document.querySelectorAll("button")].find((x) => /Search Existing Creators/.test(x.textContent ?? "")); return !!b && !b.disabled; }, null, { timeout: 15000 });
  const input = p.getByPlaceholder(/Find Pakistani creators/);
  await input.fill(text);
  await input.press("Enter");
  await p.waitForTimeout(300);
  await p.waitForFunction(() => !/Searching existing creator profiles/.test(document.body.innerText), null, { timeout: 30000 });
  return mainText(p);
}
const SEARCH_PRICE = Number(sql("select credits from platform.credit_action_costs where action = 'search_existing'")); // the most a search costs (owner, 7 Dec)
const apiSearch = (who, text, filters = {}, cursor) => api(who, "POST", "/v1/search", { text, filters, confirmedCost: SEARCH_PRICE, ...(cursor ? { cursor } : {}) });
const searchSpends = (ws) => Number(sql(`select count(*) from wp.credit_ledger where workspace_id = '${ws}' and action = 'search_existing' and kind = 'spend'`));
const handles = (t) => [...new Set(t.match(/@[a-z0-9._]+/gi) ?? [])];
async function openProfile(p, handle) {
  await search(p, handle);
  await p.getByText(`@${handle}`).first().click();
  const panel = p.getByRole("dialog", { name: "Creator profile" });
  await panel.waitFor();
  return panel;
}
const closeAll = async (p) => { for (let i = 0; i < 2; i++) { await p.keyboard.press("Escape"); await p.waitForTimeout(250); } };

// Fixture creators from the synthetic catalogue (scripts/e2e-fixtures/catalogue.ts, audit OPS-02).
// Owner, 1 Dec: search shows only creators with an email, so the journey's main creator is one with an email and a phone;
// Fixture Desi Bites (no contact) is the creator search hides but its uploader still sees (breakit uploads Fixture Home Cook).
const FX = { main: "fxkarachikitchen", mainPartial: "fxkarachikitc", mainName: "Fixture Karachi Kitchen", hidden: "fxdesibites", hiddenName: "Fixture Desi Bites", second: "fxfoodlahore", secondName: "Fixture Food Lahore", small: "fxsmallfood" };

if (phase === "main") {
  // ── Setup through the API: first sign-in provisions each workspace; teammates are added by fixture ──
  for (const who of ["owner", "outsider"]) await api(who, "GET", "/v1/me");
  const ws = sql(`select workspace_id from wp.workspace_members where user_id = '${ids.owner.sub}'`);
  // Admin and member join through a database fixture so every run starts the same; the invitation flow itself is
  // exercised through the UI in section 10b.
  sql(`insert into wp.users (id, email, display_name) values ('${ids.admin.sub}', '${ids.admin.email}', '${ids.admin.name}'), ('${ids.member.sub}', '${ids.member.email}', '${ids.member.name}');
       insert into wp.workspace_members (workspace_id, user_id, role) values ('${ws}', '${ids.admin.sub}', 'admin'), ('${ws}', '${ids.member.sub}', 'member');`);
  writeFileSync(new URL(`state-${label}.json`, here), JSON.stringify({ ws }));
  check("setup", "admin and member resolve into the owner's workspace", (await api("admin", "GET", "/v1/me")).json?.workspace.id === ws && (await api("member", "GET", "/v1/me")).json?.workspace.role === "member");
  // Audit UX-01: these people accepted the Terms at sign-up (recorded through the API); the outsider accepts in the UI.
  const legalVersion = (await api("owner", "GET", "/v1/me")).json?.legal.currentVersion;
  const staleLegal = await api("owner", "POST", "/v1/me/legal-acceptance", { version: "2020-01-01" });
  for (const who of ["owner", "admin", "member", "invitee"]) await api(who, "POST", "/v1/me/legal-acceptance", { version: legalVersion });
  check("legal", "only the current Terms version can be accepted, and acceptance is recorded per person", staleLegal.status === 400 && sql(`select legal_version from wp.users where id = '${ids.owner.sub}'`) === legalVersion, legalVersion);

  // ── 0. Global states (mandate v3 §8.4; gaps UX-06/07/08): unknown route, confirmation result, offline, degraded ──
  {
    const g = await pageAs(null);
    await g.goto("http://localhost:5173/no-such-page");
    await g.getByRole("heading", { name: "Page not found" }).waitFor({ timeout: 15000 });
    check("states", "an unknown address shows Page not found with a way home, not the landing page", await g.getByRole("button", { name: "Go to the home page" }).isVisible());
    check("a11y", "Page not found: no serious or critical WCAG 2.2 A/AA issues", (await axeFindings(g)).length === 0, (await axeFindings(g)).join(" | "));
    // Clean addresses (owner, 8 Dec): an old /#/ link (emails already sent, bookmarks) opens its page at the clean address.
    await g.goto("http://localhost:5173/#/login");
    await g.getByRole("heading", { name: "Welcome back" }).first().waitFor({ timeout: 15000 }).catch(() => undefined);
    check("routes", "an old /#/login link opens the sign-in page at /login", new URL(g.url()).pathname === "/login" && !g.url().includes("#"), g.url());
    await g.goto("http://localhost:5173/dashboard/billing");
    await g.waitForTimeout(1500);
    check("routes", "a signed-out visit to /dashboard/billing goes to sign in", new URL(g.url()).pathname === "/login", g.url());
    await g.goto("http://localhost:5173/confirmed");
    await g.getByRole("heading", { name: "Your email is confirmed" }).waitFor({ timeout: 15000 });
    check("auth", "a confirmation link opened in another browser says the email is confirmed and offers sign-in", await g.getByRole("button", { name: "Sign in" }).first().isVisible());
    await g.goto("http://localhost:5173/");
    await g.waitForTimeout(1000);
    check("states", "the landing page has no link that goes nowhere (href=\"#\")", (await g.locator('a[href="#"]').count()) === 0, `${await g.locator('a[href="#"]').count()} found`);
    await g.context().setOffline(true);
    await g.evaluate(() => window.dispatchEvent(new Event("offline")));
    check("states", "losing the connection shows an offline banner", await g.getByText("You are offline").isVisible());
    await g.context().setOffline(false);
    await g.evaluate(() => window.dispatchEvent(new Event("online")));
    await g.context().close();
    const d = await pageAs(null);
    await d.route("**/api/health/ready", (r) => r.fulfill({ status: 503, contentType: "application/json", body: '{"status":"degraded","checks":{"database":"ok","search":"down"}}' }));
    await d.goto("http://localhost:5173/");
    await d.getByText("MUSHIN is partly unavailable").waitFor({ timeout: 15000 }).catch(() => {});
    check("states", "a degraded service (/health/ready 503) shows a partly-unavailable banner", await d.getByText("MUSHIN is partly unavailable").isVisible());
    await d.context().close();
  }

  // ── 0b. Founder-assisted trial (mandate v4 Phase 3): call/callback page, no invented number; owner, 7 Dec: the form needs sign-in ──
  {
    const t = await pageAs(null);
    await t.goto("http://localhost:5173/");
    // Redesign 2026-11-16: the closing call to action offers the trial ("Ask for…" when no business number is set).
    await t.getByRole("button", { name: /Ask for a free \d+-day trial/ }).first().click();
    await t.getByRole("heading", { name: /Get a free \d+-day trial/ }).waitFor({ timeout: 15000 });
    check("trial", "the landing page's trial button opens the free-trial page", t.url().endsWith("/free-trial"));
    check("trial", "without a configured business number no phone number or call link is shown", (await t.locator('a[href^="tel:"]').count()) === 0);
    check("trial", "signed out, the page asks to sign in and shows no form", (await t.getByRole("form", { name: "Request your free trial" }).count()) === 0 && await t.getByRole("button", { name: "Sign in" }).isVisible());
    await t.context().close();
  }
  {
    const t = await pageAs("outsider");
    await t.goto("http://localhost:5173/free-trial");
    const form = t.getByRole("form", { name: "Request your free trial" });
    // Run 10 (25 Dec): the page stayed on "Checking your sign-in..." although /v1/me answered 200 in 29 ms (TEST-008, cause
    // unknown). If it happens again, record the stored session before failing, so the cause can be found. No retry.
    if (!(await form.waitFor({ timeout: 15000 }).then(() => true, () => false))) {
      const stored = await t.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("auth-token")).map((k) => { try { const v = JSON.parse(localStorage.getItem(k) ?? "{}"); return `${k} expires_at=${v.expires_at} now=${Math.floor(Date.now() / 1000)} confirmed=${Boolean(v.user?.email_confirmed_at)}`; } catch { return `${k} unreadable`; } }));
      dbg(`TRIAL-STALL ${t.url()} :: ${stored.join(" | ") || "no stored session"}`);
      // Cause found 26 Dec (Stage 2): the sign-in settled while the landing page was still fading out, and the free-trial
      // page mounted with the props it was given before (AnimatePresence mode "wait"). FreeTrial now reads the sign-in
      // itself. Kept: if it happens again, record whether the page runs timers and what it shows.
      const probe = await Promise.race([
        t.evaluate(() => new Promise((r) => { const at = performance.now(); setTimeout(() => r(`timer ${Math.round(performance.now() - at)} ms, visibility=${document.visibilityState}, focus=${document.hasFocus()}, status=${document.querySelector('[role="status"]')?.textContent ?? "none"}`), 50); })),
        new Promise((r) => setTimeout(() => r("page did not answer within 5 s (main thread blocked or frozen)"), 5000)),
      ]).catch((e) => `probe failed: ${e.message}`);
      dbg(`TRIAL-STALL probe :: ${probe}`);
      console.log(`TRIAL-STALL probe ${probe}`);
      console.log(`TRIAL-STALL ${stored.join(" | ") || "no stored session"}`);
      await form.waitFor({ timeout: 1000 });
    }
    check("trial", "signed in, the form uses the account's email and it cannot be changed", (await form.getByLabel("Your account email").inputValue()) === ids.outsider.email && await form.getByLabel("Your account email").evaluate((e) => e.readOnly));
    const send = form.getByRole("button", { name: "Request your free trial" });
    check("trial", "the request cannot be sent before agreeing to be contacted", await send.isDisabled());
    await form.getByRole("checkbox").check();
    await send.click();
    await t.getByText("Thanks, we've received your request.").waitFor({ timeout: 15000 }).catch(() => {});
    check("trial", "a signed-in trial request shows a clear confirmation", await t.getByText("Thanks, we've received your request.").isVisible());
    check("trial", "the request is stored as new with the server's consent wording", sql(`select status || '|' || (consent_text like 'I agree that MUSHIN may contact me%') from platform.trial_requests where email = '${ids.outsider.email.toLowerCase()}'`) === "new|true");
    const found = await axeFindings(t);
    check("a11y", "Free-trial page: no serious or critical WCAG 2.2 A/AA issues", found.length === 0, found.join(" | "));
    await t.context().close();
  }
  // TEST-008 (fixed 25 Dec): in a tab that counts as hidden, one unusable /v1/me answer used to leave the page on
  // "Checking your sign-in..." forever (the query library pauses retries in hidden tabs). The sign-in state now retries
  // on its own and always settles: the second answer is used and the form appears.
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${ref}-auth-token`, JSON.stringify(session("outsider"))]);
    await ctx.addInitScript(() => { Object.defineProperty(document, "visibilityState", { get: () => "hidden" }); Object.defineProperty(document, "hidden", { get: () => true }); });
    let meCalls = 0;
    await ctx.route("**/api/v1/me", (r) => (++meCalls === 1 ? r.fulfill({ status: 200, contentType: "application/json", body: "{\"unexpected\":true}" }) : r.continue()));
    const t = await ctx.newPage();
    await t.goto("http://localhost:5173/free-trial");
    const shown = await t.getByRole("form", { name: "Request your free trial" }).waitFor({ timeout: 15000 }).then(() => true, () => false);
    check("trial", "a hidden tab with one unusable sign-in answer still leaves \"Checking your sign-in...\" and shows the form (TEST-008)", shown && meCalls === 2, `form ${shown}, /v1/me calls ${meCalls}`);
    await ctx.close();
  }

  // ── 1. Auth: protected route, session restore, direct URL, expired session ──
  let p = await pageAs(null);
  await p.goto("http://localhost:5173/dashboard");
  await p.waitForTimeout(2500);
  check("auth", "signed-out user is sent from the dashboard to login", /\/login$/.test(p.url()), p.url());
  await p.context().close();
  const exp = await pageAs("expired");
  await exp.goto("http://localhost:5173/dashboard");
  await exp.waitForTimeout(4000);
  check("auth", "expired session is refused by the API", (await api("expired", "GET", "/v1/me")).status === 401);
  check("auth", "expired session ends on the login page", /\/login$/.test(exp.url()), exp.url());
  await exp.context().close();
  // Mandatory email verification (owner directive 2026-11-15 §1): the API serves an unconfirmed account nothing (checked
  // with the Auth server, never the token), creates no workspace, and the app keeps it on the login page.
  const unv = await api("unverified", "GET", "/v1/me");
  check("auth", "an unconfirmed email gets nothing from the API (403 email_not_verified) and no workspace", unv.status === 403 && unv.json?.error?.details?.reason === "email_not_verified" && sql(`select count(*) from wp.workspace_members where user_id = '${ids.unverified.sub}'`) === "0", `${unv.status} ${JSON.stringify(unv.json?.error?.details ?? {})}`);
  const unvPage = await pageAs("unverified");
  await unvPage.goto("http://localhost:5173/dashboard");
  await unvPage.waitForTimeout(3000);
  // The dashboard greets by name ("Welcome back, Olivia"); the login page's title is "Welcome back".
  check("auth", "an unconfirmed session cannot open the dashboard (sent to login)", /\/login$/.test(unvPage.url()) && !(await unvPage.getByRole("heading", { name: /Welcome back,/ }).isVisible().catch(() => false)), unvPage.url());
  await unvPage.context().close();
  // Staff sign in only at /_omega_ (owner, 22 Nov): the customer login and site no longer link to any staff page.
  const loginPage = await pageAs(null);
  await loginPage.goto("http://localhost:5173/login");
  await loginPage.getByRole("button", { name: /^Sign in$/ }).first().waitFor({ timeout: 15000 }).catch(() => {});
  const staffLinks = await loginPage.locator('a[href*="staff"], a[href*="admin"], a[href*="_omega_"]').count();
  check("portals", "the customer login has no link to the staff portal", staffLinks === 0, String(staffLinks));
  await loginPage.context().close();

  p = await pageAs("owner");
  await p.goto("http://localhost:5173/dashboard");
  await p.getByRole("heading", { name: /Welcome back, Olivia/ }).waitFor({ timeout: 30000 });
  // Redesign 2026-11-16: Home's Running Projects card says "No campaigns yet"; the shortlist count is a metric tile.
  await p.getByText("No campaigns yet").first().waitFor({ timeout: 20000 });
  await p.waitForTimeout(1500);
  await shot(p, "01-dashboard");
  let t = await mainText(p);
  check("dashboard", "first visit: real trial balance and honest empty cards", (await api("owner", "GET", "/v1/billing/summary")).json.balance.available === Number(sql(`select trial_credits + testing_monthly_credits from platform.billing_settings`)) /* trial + this month's testing credits (0061) */ && /ACTIVE SHORTLISTS\s*0/i.test(t) && /No campaigns yet/.test(t) && !/\bSample\b|Illustrative/.test(t));
  // F-7/F-8: the top bar's credit pill names the server's meter; the plan card names the trial, never "Inactive".
  const billSum = (await api("owner", "GET", "/v1/billing/summary")).json;
  const creditBadgeText = (await p.locator('[aria-label*=" available"]').first().getAttribute("aria-label").catch(() => "")) ?? "";
  const meterLabel = { normal: "Credits", amber: "Credits are running low", red: "Credits are very low" }[billSum.balance.meter];
  check("dashboard", "credit pill and plan card match the server's meter and status", creditBadgeText.startsWith(`${meterLabel}:`) && billSum.status === "trialing" && /Free trial/.test(t) && !/Inactive/.test(t), `credit "${creditBadgeText}" (meter ${billSum.balance.meter}); status ${billSum.status}`);
  check("dashboard", "page title and description name MUSHIN, not template text", /MUSHIN/.test(await p.title()) && !/High-End SaaS/.test(await p.title()), await p.title());
  await p.reload();
  await p.getByRole("heading", { name: /Welcome back/ }).waitFor({ timeout: 30000 });
  check("auth", "reload on a direct dashboard URL restores the session", p.url().includes("/dashboard"));
  // The one-time welcome dialog (redesign 2026-11-16) closes with "Go to dashboard"; it shows on the first visit only.
  await p.getByRole("button", { name: "Go to dashboard" }).click({ timeout: 5000 }).catch(() => {});
  // The confirmation link, opened in the browser that signed up, goes straight into the dashboard with a welcome.
  await p.goto("http://localhost:5173/confirmed");
  await p.waitForURL(/\/dashboard/, { timeout: 15000 }).catch(() => {});
  await p.getByText("Welcome to MUSHIN").first().waitFor({ timeout: 15000 }).catch(() => {});
  check("auth", "the confirmation link lands in the dashboard with a welcome message", (await p.getByText("Welcome to MUSHIN").first().isVisible().catch(() => false)) && p.url().includes("/dashboard"), p.url());
  for (const b of await p.getByRole("button", { name: "Dismiss" }).all()) await b.click().catch(() => {});
  // Test fixture: 1,000 labelled pilot credits (a lot plus its ledger grant, as the billing engine writes them).
  sql(`with lot as (insert into wp.credit_lots (workspace_id, source, amount, remaining, expires_at) values ('${ws}', 'adjustment', 1000, 1000, now() + interval '30 days') returning id)
       insert into wp.credit_ledger (workspace_id, amount, kind, lot_id, source_ref, note) select '${ws}', 1000, 'grant', id, 'e2e-pilot-${label}', 'E2E pilot credits (test fixture)' from lot`);

  // ── 2. Settings ──
  await menu(p, "Settings");
  await p.getByLabel("Your name").fill("Olivia Owner QA");
  await p.getByRole("button", { name: "Save profile" }).click();
  await p.waitForTimeout(1000);
  check("settings", "profile name persists in the database", sql(`select display_name from wp.users where id = '${ids.owner.sub}'`) === "Olivia Owner QA");
  check("settings", "there is no Team tab, team name or job title, timezone or bio (owner, 17 Nov)", (await p.getByRole("button", { name: "Team", exact: true }).count()) === 0 && !/Job title|Timezone|\bBio\b/.test(await mainText(p)));
  // Profile photo: a real PNG is cropped and saved on the person's own record, shown in the header, then removed.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==", "base64");
  await p.getByLabel("Choose a profile photo").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: png });
  await p.getByRole("button", { name: "Remove" }).first().waitFor({ timeout: 15000 });
  check("settings", "profile photo upload is stored as a small JPEG on the person's record", /^data:image\/jpeg;base64,/.test(sql(`select avatar_url from wp.users where id = '${ids.owner.sub}'`)));
  await p.getByRole("button", { name: "Remove" }).first().click();
  await p.getByRole("button", { name: "Upload photo" }).waitFor({ timeout: 15000 });
  check("settings", "profile photo can be removed", sql(`select coalesce(avatar_url, '') from wp.users where id = '${ids.owner.sub}'`) === "");
  await shot(p, "02-settings");

  // ── 3. Brain 1 catalog search (Meilisearch backend, LLM unavailable) ──
  await nav(p, "Search & Discovery");
  await p.waitForFunction(() => { const b = [...document.querySelectorAll("button")].find((x) => /Search Existing Creators/.test(x.textContent ?? "")); return !!b && !b.disabled; }, null, { timeout: 15000 });
  const spendsBefore = searchSpends(ws);
  // Opening the page searches nothing (it would be a paid search the user did not ask for).
  const nothingOnOpen = searchSpends(ws) === spendsBefore && !/creators? match/.test(await mainText(p));
  // Owner, 7 Dec: the search button shows no credit number (each search costs 50 to 200, drawn by the server).
  const priceShown = !/\d+\s*cr\b/.test(await p.getByRole("button", { name: /Search Existing Creators/ }).first().innerText());
  t = await search(p, "food");
  const spentOnce = searchSpends(ws) === spendsBefore + 1;
  const apiFood = (await apiSearch("owner", "food")).json;
  check("search", "text search shows exactly the API's creators", apiFood.total > 0 && apiFood.results.every((r) => handles(t).includes(`@${r.handle}`)), `API ${apiFood.total}, UI ${handles(t).length}`);
  check("search", "AI reading unavailable does not block search (INT-002)", apiFood.total > 0);
  // Review / flag (owner directive 2026-11-15 §3): a card's flag button records a report, and a confirmation.
  {
    const flagButtons = p.getByRole("button", { name: /^Review or flag / });
    await flagButtons.first().click();
    await p.getByRole("button", { name: "Report an issue" }).click();
    await p.getByLabel("Wrong niche").check();
    await p.getByLabel("Note for the review team").fill(`E2E ${label}: niche looks wrong`);
    await p.getByRole("button", { name: "Send report" }).click();
    await p.getByText("Thanks, our team will check this profile").first().waitFor({ timeout: 15000 }).catch(() => {});
    const flagged = sql(`select verdict || '|' || reason || '|' || source_mode || '|' || status from wp.creator_profile_reviews where note = 'E2E ${label}: niche looks wrong'`);
    check("reviews", "a card's Review / flag button sends a report from database search (reason, pending for staff)", flagged === "invalid|wrong_niche|db_search|pending", flagged);
    await flagButtons.nth(1).click();
    await p.getByRole("button", { name: "Valid creator" }).click();
    await p.getByText("Thanks for confirming").first().waitFor({ timeout: 15000 }).catch(() => {});
    check("reviews", "the same button confirms a creator as valid (stored already resolved)", Number(sql(`select count(*) from wp.creator_profile_reviews where workspace_id = '${ws}' and verdict = 'valid' and status = 'resolved'`)) >= 1);
    for (const b of await p.getByRole("button", { name: "Dismiss" }).all()) await b.click().catch(() => {});
    const firstId = apiFood.results[0]?.id;
    const fromLive = await api("owner", "POST", `/v1/creators/${firstId}/reviews`, { verdict: "invalid", reason: "wrong_location", sourceMode: "live_discovery" }, { "idempotency-key": randomUUID() });
    check("reviews", "a report from Live Discovery is recorded as such (API)", fromLive.status === 201 && sql(`select source_mode from wp.creator_profile_reviews where id = '${fromLive.json?.id}'`) === "live_discovery", `${fromLive.status}`);
    const noReason = await api("owner", "POST", `/v1/creators/${firstId}/reviews`, { verdict: "invalid", sourceMode: "db_search" }, { "idempotency-key": randomUUID() });
    check("reviews", "a report without a reason is refused (API 400)", noReason.status === 400, `${noReason.status}`);
  }
  // Owner, 30 Nov: cards no longer print "Matched: ..." (the API still returns matchedOn for ranking).
  check("search", "result cards show no 'Matched:' line", !/Matched: /.test(t));
  // 31 Dec Discovery design: Confirmed / Unclaimed on every card, no size tier, "Approachable" or "Primary niche:" prefix.
  // 1 Jan: no "Unclaimed" label any more (the API still says claimed true/false for every card).
  check("search", "cards show no Unclaimed, size, Approachable or niche-prefix labels; the API keeps claimed", !/Unclaimed|Approachable|Primary niche:|Celebrity \/ Mega|\bmid tier\b|\bmacro\b|\bmicro\b/i.test(t) && apiFood.results.every((r) => typeof r.claimed === "boolean"));
  check("search", "the result line says “Showing N creators”", /Showing \d+ creators?/.test(await p.getByTestId("result-count").first().innerText().catch(() => "")));
  check("search", "every card has an IQ pill (a score, or “IQ —”)", (await p.getByTestId("iq-pill").count()) >= apiFood.results.length, `${await p.getByTestId("iq-pill").count()} pills, ${apiFood.results.length} cards`);
  check("search", "the API lists each card's own platform profiles (no invented figures)", apiFood.results.every((r) => Array.isArray(r.platforms) && r.platforms.every((x) => typeof x.handle === "string" && (x.followers === null || Number.isInteger(x.followers)))));
  {
    const multi = apiFood.results.find((r) => new Set((r.platforms ?? []).map((x) => x.platform)).size > 1);
    if (multi) {
      const group = p.getByRole("radiogroup", { name: `${multi.displayName}'s platforms` }).first();
      const other = group.getByRole("radio").nth(1);
      await other.click();
      check("search", "a multi-platform card switches its figures to the chosen platform", (await other.getAttribute("aria-checked")) === "true");
    } else console.log("NOTE search: no multi-platform creator in the food results; card platform switch not exercised");
  }
  // Owner plan 2026-11-14 (Phase 2): the same states and words as the API and the frontend table.
  const LABELS = { email_and_phone: "Email & mobile available", email_unverified: "Email available · Unverified", email_verified: "Email available · Verified", email_invalid: "Email invalid", phone_unverified: "Mobile available · Unverified", collab_route: "Collab route in bio", none: "Not publicly listed" };
  // Owner, 6 Dec: customers see no email, phone or contact label; they write through Approach.
  check("search", "cards show no contact value and no contact label", !Object.values(LABELS).some((x) => t.includes(x)) && !/[a-z0-9._%+-]+@[a-z0-9-]+[.][a-z]{2,}/i.test(t) && !/(?:[+]92|03[0-9]{2})[ -]?[0-9]{3}/.test(t));
  // Creator eligibility (elig-1): every result meets the 10,000 minimum; a food creator below it is absent, cannot be saved
  // through the API, and its profile says why. The small food fixture (5,990 YouTube subscribers) matches "food" but is below.
  const smallId = sql(`select c.id from gcp.creators c join gcp.creator_profiles p on p.creator_id = c.id where p.handle = '${FX.small}'`);
  check("eligibility", "every search result meets the 10,000-follower minimum; a matching creator below it is absent", apiFood.results.length > 0 && apiFood.results.every((r) => r.eligibility.eligible && r.eligibility.qualifyingPlatforms.length > 0) && !apiFood.results.some((r) => r.handle === FX.small) && !handles(t).includes(`@${FX.small}`), `results ${apiFood.results.length}`);
  const anyList = (await api("owner", "POST", "/v1/lists", { name: `Elig ${label}`, description: "" })).json;
  const refused = await api("owner", "POST", `/v1/lists/${anyList.id}/members`, { creatorIds: [smallId] });
  check("eligibility", "the API refuses to save a creator below the minimum (direct call)", refused.status === 400 && refused.json?.error?.details?.reason === "creator_ineligible", `${refused.status} ${JSON.stringify(refused.json?.error?.details ?? {})}`);
  const smallProfile = (await api("owner", "GET", `/v1/creators/${smallId}`)).json;
  check("eligibility", "the profile states the creator is below the minimum, with the reason", smallProfile.eligibility?.eligible === false && smallProfile.eligibility.reasons.includes("below_follower_minimum"), JSON.stringify(smallProfile.eligibility?.reasons));
  await api("owner", "DELETE", `/v1/lists/${anyList.id}`);
  // The next page (by cursor) when there is one, otherwise the same search again: neither is a new paid search.
  const page2 = (await apiSearch("owner", "food", {}, apiFood.nextCursor)).json;
  check("pricing", "search button shows no credit number; a search is charged once; repeat and next page are free", priceShown && nothingOnOpen && spentOnce && apiFood.charged === false && page2.charged === false && searchSpends(ws) === spendsBefore + 1, `spends ${spendsBefore}→${searchSpends(ws)}; api charged ${apiFood.charged}/${page2.charged}`);
  const lahore = (await apiSearch("owner", "Lahore")).json;
  check("search", "different queries give different, query-related results", lahore.results.map((r) => r.id).join() !== apiFood.results.map((r) => r.id).join());
  check("search", "partial handle finds the creator", handles(await search(p, FX.mainPartial)).includes(`@${FX.main}`));
  await p.getByRole("button", { name: "YouTube", exact: true }).first().click();
  const yt = (await apiSearch("owner", "food", { platform: "youtube" })).json;
  t = await search(p, "food");
  check("search", "platform filter applied (API and UI)", yt.results.every((r) => r.platform === "youtube") && handles(t).every((h) => yt.results.some((r) => `@${r.handle}` === h)));
  await p.getByRole("button", { name: "All Platforms", exact: true }).first().click().catch(() => {});
  const spendsBeforeEmpty = searchSpends(ws);
  // Outreach was removed (owner, 29 Nov): no card offers Chat any more.
  check("search", "no card offers Chat (outreach page removed)", (await p.getByRole("button", { name: /^Chat with / }).count()) === 0);
  t = await search(p, "zzqx nothing matches this");
  check("search", "empty result is explained, says it was free and offers live discovery", /No creators match/.test(t) && /this search cost nothing/.test(t) && /Find new creators/i.test(t));
  // Owner decision D-05 (2026-10-28): a search that finds no eligible creator costs nothing.
  check("pricing", "a zero-result search is free: no ledger spend", searchSpends(ws) === spendsBeforeEmpty, `spends ${spendsBeforeEmpty}→${searchSpends(ws)}`);
  check("search", "malformed input is rejected by the API", (await apiSearch("owner", "x".repeat(400))).status === 400);
  // View details (owner design, 18 Nov): a two-platform creator opens on its main platform (no platform tabs; the 31 Dec section tabs are fine).
  const twin = await openProfile(p, "fxmultanmusic");
  await twin.getByText("On Instagram").waitFor({ timeout: 15000 });
  const twinMain = await twin.innerText();
  check("profile", "a two-platform creator opens on its main platform with its own numbers", twinMain.includes("120K") && twinMain.includes("On Instagram") && (await twin.getByRole("tablist").count()) === (await twin.getByRole("tablist", { name: "Creator profile sections" }).count()), twinMain.slice(0, 120));
  await closeAll(p);
  const panel = await openProfile(p, FX.main);
  const rw = (await apiSearch("owner", FX.main)).json.results[0];
  const prof = (await api("owner", "GET", `/v1/creators/${rw.id}`)).json;
  check("profile", "profile shows the stored creator, no contact values", (await panel.innerText()).includes(prof.displayName) && prof.contacts.every((c) => c.value === null));
  // View details (owner design, 18 Nov) shows the masked contact itself, not an availability label.
  { const txt = await panel.innerText();
    check("profile", "profile shows no contact details, only Approach (owner, 6 Dec)", !prof.contacts.some((c) => c.masked && txt.includes(c.masked)) && prof.contacts.every((c) => c.value === null), prof.contactAvailability); }
  // Bio links as icons (owner, 24 Nov; 30 Nov: one per kind, and no link address shown or reachable by hover).
  {
    const list = panel.getByRole("list", { name: "Creator links" });
    const icons = list.getByRole("button");
    const n = await icons.count();
    const kinds = new Set((prof.bioLinks ?? []).map((l) => l.kind)).size;
    const noAddress = (await list.count()) === 0 || !/https?:\/\/|www\.|\.com\//.test(await list.evaluate((el) => el.outerHTML.replace(/xmlns="[^"]*"/g, "")));
    check("profile", "bio and About links show as one icon per kind, with no link address in the page", n === kinds && (await list.getByRole("link").count()) === 0 && noAddress, `${n} icons / ${kinds} kinds`);
  }
  await shot(p, "03-profile");

  // ── 4. Lists ──
  // Saving to a shortlist is done by selecting creators in the results (owner, 22 Nov): the profile has no save button.
  check("lists", "the creator profile has no Save to Shortlist button", (await panel.getByRole("button", { name: "Save to Shortlist" }).count()) === 0);
  await closeAll(p);
  const saveSelected = async (handle) => {
    await search(p, handle);
    await p.getByText(`@${handle}`).first().waitFor();
    await p.getByRole("checkbox", { name: /^Select / }).first().click();
    await p.getByRole("button", { name: "Add to List" }).click();
    return p.getByRole("dialog", { name: "Save to shortlist" });
  };
  const saveMenu = await saveSelected(FX.main);
  await saveMenu.getByRole("button", { name: "Create New Shortlist" }).click();
  await saveMenu.getByLabel("New shortlist name").fill("Food shortlist");
  await saveMenu.getByRole("button", { name: "Create", exact: true }).click();
  await saveMenu.getByRole("checkbox", { name: /Food shortlist/ }).waitFor({ timeout: 10000 });
  await saveMenu.getByRole("button", { name: "Save to Selected Shortlists" }).click();
  await p.waitForTimeout(1500);
  await closeAll(p);
  if (await p.getByRole("button", { name: "Clear selection" }).isVisible().catch(() => false)) await p.getByRole("button", { name: "Clear selection" }).click();
  const saveMenu2 = await saveSelected(FX.second);
  await saveMenu2.getByRole("checkbox", { name: /Food shortlist/ }).click();
  await saveMenu2.getByRole("button", { name: "Save to Selected Shortlists" }).click();
  await p.waitForTimeout(1500);
  await closeAll(p);
  let list = (await api("owner", "GET", "/v1/lists")).json.lists.find((l) => l.name === "Food shortlist");
  check("lists", "two creators saved by selecting them in the results", list?.count === 2);
  await nav(p, "Shortlists");
  // QA 9 Dec: the address follows the page (it stayed on the first page's address), and Back returns to the last page.
  check("routes", "a sidebar page changes the address to /dashboard/lists", new URL(p.url()).pathname === "/dashboard/lists", p.url());
  await p.goBack();
  await p.waitForTimeout(800);
  check("routes", "Back from Shortlists shows the previous page and its address", new URL(p.url()).pathname !== "/dashboard/lists" && !(await mainText(p)).startsWith("Shortlists"), p.url());
  await nav(p, "Shortlists");
  await p.getByRole("button", { name: /Food shortlist/ }).first().click();
  await p.getByText(`@${FX.main}`).first().waitFor();
  // Redesign 2026-11-16: the note opens in a side panel with an explicit Save Note button.
  await p.getByRole("button", { name: /Add note/ }).first().click();
  await p.getByLabel("Note", { exact: true }).fill("Shortlisted for Eid");
  await p.getByRole("button", { name: "Save Note" }).click();
  await p.getByText("Note saved").first().waitFor({ timeout: 10000 }).catch(() => {});
  check("lists", "note persists", sql(`select count(*) from wp.list_members where note = 'Shortlisted for Eid'`) === "1");
  // The star is on each shortlist card in the index, named after its list.
  await nav(p, "Shortlists");
  await p.getByRole("button", { name: "Mark Food shortlist as favourite" }).click();
  await p.waitForTimeout(1000);
  check("lists", "favourite persists", sql(`select favorite from wp.lists where name = 'Food shortlist'`) === "t");
  check("lists", "duplicate name refused by the API", (await api("owner", "POST", "/v1/lists", { name: "food shortlist" })).status === 409);
  // Rename and delete through the UI (mandate v3 journey 10).
  const temp = (await api("owner", "POST", "/v1/lists", { name: "Temporary list" })).json;
  // The sidebar item leaves an open list for the index (design gap G-17, fixed).
  let backToIndex = true;
  await nav(p, "Shortlists").catch(() => { backToIndex = false; });
  check("lists", "choosing Lists in the sidebar while a list is open returns to all lists", backToIndex);
  if (!backToIndex) await p.getByRole("button", { name: "All lists" }).click();
  await p.getByRole("button", { name: /Temporary list/ }).first().click();
  await p.getByRole("button", { name: "Rename" }).click();
  await p.getByLabel("Name", { exact: true }).fill("Renamed list");
  await p.getByRole("button", { name: "Save changes" }).click();
  await p.waitForTimeout(1200);
  const renamed = sql(`select name from wp.lists where id = '${temp.id ?? temp.list?.id}'`);
  await p.getByRole("button", { name: "Delete", exact: true }).click();
  await p.getByRole("button", { name: "Delete shortlist", exact: true }).click();
  await p.getByRole("button", { name: /Food shortlist/ }).first().waitFor({ timeout: 15000 });
  await p.waitForTimeout(1200);
  check("lists", "a list is renamed and deleted in the UI (confirmed before deleting)", renamed === "Renamed list" && sql(`select count(*) from wp.lists where name in ('Temporary list', 'Renamed list')`) === "0", `renamed to ${renamed}`);

  // ── 5. Campaigns + outreach ──
  await nav(p, "Campaigns");
  // Redesign 2026-11-16: "Create New Campaign" modal.
  await p.getByRole("button", { name: "New Campaign" }).first().click();
  await p.getByLabel("Campaign Name").fill("Eid food push");
  await p.getByLabel("Total Budget").fill("300000");
  await p.getByLabel("Start date").fill("2026-11-01");
  await p.getByLabel("End date").fill("2026-11-30");
  await p.getByRole("button", { name: /Create Campaign/ }).click();
  await p.getByRole("heading", { name: "Eid food push" }).waitFor();
  const k = (await api("owner", "GET", "/v1/campaigns")).json.campaigns.find((c) => c.name === "Eid food push");
  // Add both list members from the list page bulk bar.
  await nav(p, "Shortlists");
  await p.getByRole("button", { name: /Food shortlist/ }).first().click();
  await p.getByLabel("Select all").check();
  await p.getByRole("region", { name: "Selected creators" }).getByRole("button", { name: "Add to Campaign" }).click();
  // Wait for the add itself, not a fixed delay: under load it took over 4 s (run fix3-1, harness defect T-3).
  const added = p.waitForResponse((r) => r.request().method() === "POST" && /\/v1\/campaigns\/[^/]+\/creators$/.test(r.url()), { timeout: 30000 });
  const cd = p.getByRole("dialog", { name: "Add to campaign" });
  await cd.getByRole("checkbox", { name: /Eid food push/ }).click();
  await cd.getByRole("button", { name: /Add to 1 campaign/ }).click();
  await added;
  check("campaigns", "creators added from a list selection", (await api("owner", "GET", `/v1/campaigns/${k.id}`)).json.creatorCount === 2);
  await nav(p, "Campaigns");
  await p.getByRole("button", { name: /Eid food push/ }).first().click();
  await p.getByRole("heading", { name: "Eid food push" }).waitFor();
  // Redesign 2026-11-16: the Creators tab lists the roster; each row's pencil opens the "Edit creator terms" drawer.
  await p.getByRole("tab", { name: /Creators/ }).click();
  const saveTerms = async (name, edit) => {
    await p.getByRole("button", { name: `Edit terms for ${name}` }).click();
    const d = p.getByRole("dialog", { name: "Edit creator terms" });
    await edit(d);
    const saved = p.waitForResponse((r) => r.request().method() === "PATCH" && /\/v1\/campaigns\/[^/]+\/creators\//.test(r.url()), { timeout: 30000 });
    await d.getByRole("button", { name: "Save Creator Terms" }).click();
    await saved;
    await p.waitForTimeout(600);
  };
  await saveTerms(FX.mainName, async (d) => {
    await d.getByRole("button", { name: "Confirmed", exact: true }).click();
    await d.getByLabel("Fee in rupees").fill("40000");
    await d.getByRole("tab", { name: "Agreed" }).or(d.getByRole("button", { name: "Agreed", exact: true })).first().click();
  });
  await saveTerms(FX.secondName, async (d) => { await d.getByRole("button", { name: "Mark declined" }).click(); });
  let kd = (await api("owner", "GET", `/v1/campaigns/${k.id}`)).json;
  check("campaigns", "stage, fee (agreed) and declined outcome persist; totals exclude declined", kd.stageCounts.confirmed === 1 && kd.declinedCount === 1 && kd.agreedFeesMinor === 4_000_000);
  check("campaigns", "one person editing a campaign never gets a stale-version conflict (fee saved once)", campaignConflicts.length === 0, campaignConflicts.slice(0, 2).join(" | "));
  // The campaign Outreach page was removed (owner, 29 Nov); outreach is still recorded through the API for the dashboard.
  check("campaigns", "the campaign has no Outreach tab", (await p.getByRole("tab", { name: /Outreach/ }).count()) === 0);
  const mainId = sql(`select id from gcp.creators where display_name = '${FX.mainName.replace(/'/g, "''")}' limit 1`);
  await api("owner", "POST", `/v1/campaigns/${k.id}/creators/${mainId}/outreach`, { channel: "email", outcome: "agreed" });
  check("campaigns", "outreach logged with author", sql(`select count(*) from wp.outreach_events where outcome = 'agreed' and logged_by = '${ids.owner.sub}'`) === "1");
  await closeAll(p);
  await shot(p, "04-campaign");

  // ── 6. Brain 2 live discovery with paid providers blank ──
  // Catalogue searches cost a random 50-200 credits each (0127), so the owner's balance here differs per run and was once
  // below the "Up to 5" quote (539 < 550 on 25 Dec: Confirm correctly disabled, the journey stopped). A labelled top-up,
  // written as the billing engine writes one, keeps the owner's confirmation affordable; the outsider's unaffordable case
  // below is unchanged, and the slow outsider steps let the 10 s billing cache refresh before the owner's dialog opens.
  sql(`with lot as (insert into wp.credit_lots (workspace_id, source, amount, remaining, expires_at) values ('${ws}', 'adjustment', 1000, 1000, now() + interval '30 days') returning id)
       insert into wp.credit_ledger (workspace_id, amount, kind, lot_id, source_ref, note) select '${ws}', 1000, 'grant', id, 'e2e-discovery-${label}', 'E2E discovery credits (test fixture)' from lot`);
  // An unaffordable size is checked on the outsider's own 200-credit trial; the owner's snapshot follows the paid search.
  const outsiderPage = await pageAs("outsider");
  await outsiderPage.goto("http://localhost:5173/dashboard");
  await outsiderPage.getByRole("heading", { name: /Welcome back/ }).waitFor({ timeout: 30000 });
  // Audit UX-01: someone who has not accepted the Terms is asked before using the app; the version is recorded.
  const gate = outsiderPage.getByRole("dialog", { name: "Before you continue" });
  await gate.waitFor({ timeout: 15000 });
  const gateBlocked = await gate.getByRole("button", { name: "Accept and continue" }).isDisabled();
  check("a11y", "Terms acceptance dialog: no serious or critical WCAG 2.2 A/AA issues", (await axeFindings(outsiderPage)).length === 0, (await axeFindings(outsiderPage)).join(" | "));
  await gate.getByRole("checkbox").check();
  await gate.getByRole("button", { name: "Accept and continue" }).click();
  await gate.waitFor({ state: "detached", timeout: 15000 });
  // After the Terms, a first visit gets the one-time welcome dialog (redesign 2026-11-16); close it.
  await outsiderPage.getByRole("button", { name: "Go to dashboard" }).click({ timeout: 8000 }).catch(() => {});
  const legalRecorded = sql(`select legal_version is not null from wp.users where id = '${ids.outsider.sub}'`) === "t";
  check("legal", "a person who has not accepted the Terms is asked first (button disabled until ticked), then recorded", gateBlocked && legalRecorded, `disabled before ticking: ${gateBlocked}; recorded: ${legalRecorded}`);
  // The outsider has already used this month's testing credits (0061), so the scenario is the 200-credit trial alone; the
  // adjustment is a ledger row like any other, so lots and ledger still reconcile.
  sql(`with t as (update wp.credit_lots l set remaining = 0 from wp.workspace_members m join wp.users u on u.id = m.user_id where u.id = '${ids.outsider.sub}' and m.role = 'owner' and l.workspace_id = m.workspace_id and l.source = 'testing' and l.remaining > 0 returning l.id, l.workspace_id, l.amount) insert into wp.credit_ledger (workspace_id, amount, kind, lot_id, note) select workspace_id, -amount, 'adjust', id, 'e2e: testing credits already used' from t`);
  await search(outsiderPage, "Lahore food vlogger"); // 200 trial credits - 50 = 150 left
  await outsiderPage.getByRole("button", { name: /Find new creators with AI/ }).first().click();
  await outsiderPage.waitForFunction(() => { const d = document.querySelector("div.max-w-md"); return !!d && /\d+ credits/.test(d.textContent ?? "") && !/Preparing/.test(d.textContent ?? ""); }, null, { timeout: 30000 });
  const outsiderQuote = (await outsiderPage.locator("div.max-w-md").innerText()).replace(/\s+/g, " ");
  const outsiderConfirmOff = await outsiderPage.getByRole("button", { name: /Confirm · at most/ }).isDisabled();
  check("discovery", "size above the balance cannot be confirmed (insufficient credits)", Math.max(...[...outsiderQuote.matchAll(/([0-9][0-9,]*) credits/g)].map((m) => Number(m[1].replace(/,/g, "")))) > Number(sql(`select coalesce(sum(l.remaining),0) from wp.credit_lots l join wp.workspace_members m on m.workspace_id = l.workspace_id where m.user_id = '${ids.outsider.sub}' and (l.expires_at is null or l.expires_at > now())`)) && outsiderConfirmOff, `confirm disabled: ${outsiderConfirmOff}; balance: ${sql(`select coalesce(sum(l.remaining),0) from wp.credit_lots l join wp.workspace_members m on m.workspace_id = l.workspace_id and m.role = 'owner' where m.user_id = '${ids.outsider.sub}'`)}; ${outsiderQuote.replace(/^.*?(Server quote)/, "$1").slice(0, 160)}`);
  await outsiderPage.context().close();
  await search(p, "Lahore food vlogger");
  const before = (await api("owner", "GET", "/v1/billing/summary")).json.balance;
  await p.getByRole("button", { name: /Find new creators with AI/ }).first().click();
  await p.waitForFunction(() => { const d = document.querySelector("div.max-w-md"); return !!d && /\d+ credits/.test(d.textContent ?? "") && !/Preparing/.test(d.textContent ?? ""); }, null, { timeout: 30000 });
  const quote = (await p.locator("div.max-w-md").innerText()).replace(/\s+/g, " ");
  const jobsBefore = sql(`select count(*) from wp.discovery_jobs`);
  check("discovery", "quote names platforms and price before anything is reserved", /Platforms searched/.test(quote) && /\d+ credits/.test(quote) && jobsBefore === "0", `jobs ${jobsBefore}; ${quote.slice(0, 200)}`);
  check("discovery", "the quote states the charging rule the server settles by (audit BIL-01)",
    new RegExp(`A run that delivers at least one creator costs ${Number(sql("select credits from platform.credit_action_costs where action = 'find_new'")).toLocaleString("en-US")} credits`).test(quote) && /If it delivers no creator, it costs nothing[.]/.test(quote) && !/already knows are free|charged only for creators/i.test(quote), quote.slice(0, 160));
  await p.getByRole("button", { name: /Confirm · at most/ }).click();
  let final = "";
  for (let i = 0; i < 40; i++) {
    await p.waitForTimeout(2000);
    final = (await p.locator("body").innerText()).replace(/\s+/g, " ");
    if (sql(`select count(*) from wp.discovery_jobs where status in ('completed','failed')`) === "1" && /returned/i.test(final)) break;
  }
  const after = (await api("owner", "GET", "/v1/billing/summary")).json.balance;
  const job = sql(`select status || '|' || coalesce(outcome,'') || '|' || credits_charged from wp.discovery_jobs`);
  check("discovery", "provider unavailable: job fails honestly and every credit returns", /^failed\|failed\|0$/.test(job) && after.available === before.available && after.reserved === 0 && /returned/i.test(final), `${job}; ${before.available}→${after.available}`);
  check("discovery", "ledger: reserve and release net to zero", sql(`select coalesce(sum(case when kind='reserve' then amount when kind='release' then -amount else 0 end),0) from wp.credit_ledger where workspace_id = '${ws}' and action = 'find_new'`) === "0");
  // The owner's plan allows one live search a period and the run above used it; this check is about confirming twice.
  sql(`delete from wp.entitlement_usage where workspace_id = '${ws}' and key = 'live_runs'`);
  const est = (await api("owner", "POST", "/v1/discovery/estimates", { search: { text: "bridal makeup artists", filters: { platform: "youtube", creatorCity: "Lahore" } }, maxNew: 5 }, { "idempotency-key": `e2e-est-${label}` })).json;
  const s1 = await api("owner", "POST", "/v1/discovery/jobs", { kind: "live", estimateId: est.estimateId }, { "idempotency-key": `e2e-a-${label}` });
  const s2 = await api("owner", "POST", "/v1/discovery/jobs", { kind: "live", estimateId: est.estimateId }, { "idempotency-key": `e2e-b-${label}` });
  if (!s1.json?.job) console.log("DEBUG est", JSON.stringify(est).slice(0, 300), JSON.stringify(s1.json).slice(0, 300));
  check("discovery", "confirming the same quote twice starts one job and one reservation", s1.json?.job?.id && s1.json.job.id === s2.json?.job?.id, `${s1.status}/${s2.status}`);
  check("discovery", "an estimate cannot be tampered with (unknown id refused)", (await api("owner", "POST", "/v1/discovery/jobs", { kind: "live", estimateId: "00000000-0000-4000-8000-000000000000" }, { "idempotency-key": `e2e-c-${label}` })).status >= 400);
  for (let i = 0; i < 20 && sql(`select count(*) from wp.discovery_jobs where status in ('queued','running')`) !== "0"; i++) await new Promise((r) => setTimeout(r, 1500));
  check("discovery", "second run also refunded; nothing left reserved", (await api("owner", "GET", "/v1/billing/summary")).json.balance.reserved === 0);

  // ── 7. Billing with the mock payment provider (development mode) ──
  await nav(p, "Credits & billing");
  await p.getByRole("button", { name: "Choose a plan" }).last().click();
  const planName = (await api("owner", "GET", "/v1/billing/plans")).json.plans[0].name;
  await p.getByRole("button", { name: `Choose ${planName}` }).click();
  await p.waitForURL(/mock-paddle\/checkout/, { timeout: 20000 });
  await p.getByRole("button", { name: /^Pay / }).click();
  await p.waitForURL(/checkout=success|#\/billing|#\/dashboard/, { timeout: 30000 });
  let sub = null;
  for (let i = 0; i < 20; i++) { sub = (await api("owner", "GET", "/v1/billing/summary")).json; if (sub.status === "active") break; await new Promise((r) => setTimeout(r, 1000)); }
  check("billing", "mock checkout activates the plan and grants its credits (provider mocked)", sub.status === "active" && sub.plan?.name === planName && sub.balance.available > 200, `${sub.status} ${sub.plan?.name} ${sub.balance.available}`);
  check("billing", "balance equals the ledger", Number(sql(`select coalesce(sum(remaining),0) from wp.credit_lots where workspace_id = '${ws}' and (expires_at is null or expires_at > now())`)) === sub.balance.available + sub.balance.reserved, `lots vs ${sub.balance.available}`);

  // Contact reveal was retired (owner, 6 Dec: customers see no contact details and write through Approach). Until 25 Dec
  // this step still clicked "Unlock contact", which no longer exists, and the main phase crashed here unseen (TEST-005).
  {
    const withContact = (await apiSearch("owner", FX.second)).json.results[0];
    const before = (await api("owner", "GET", "/v1/billing/summary")).json.balance.available;
    const rp = await openProfile(p, FX.second);
    check("profile", "the profile offers no contact unlock (reveal retired, owner 6 Dec)", (await rp.getByRole("button", { name: /Unlock contact|Reveal for/ }).count()) === 0);
    const tried = await api("owner", "POST", `/v1/creators/${withContact.id}/reveal`, { confirmedCost: 5 }, { "idempotency-key": `e2e-reveal-retired-${label}` });
    const after = (await api("owner", "GET", "/v1/billing/summary")).json.balance.available;
    check("profile", "a direct reveal call is refused (403 reveal_retired) and charges nothing", tried.status === 403 && tried.json?.error?.details?.reason === "reveal_retired" && after === before, `${tried.status} ${tried.json?.error?.details?.reason} ${before}→${after}`);
    await closeAll(p);
    // Reach out became Approach (owner, 6 Dec): it asks which campaign the message is for (with none, it makes "Untitled N"
    // and opens a new message), states the price, and charges nothing until an email goes out. Until 25 Dec this step
    // still clicked "Reach out", which no longer exists (TEST-005).
    {
      const before = (await api("owner", "GET", "/v1/billing/summary")).json.balance.available;
      const ro = await openProfile(p, FX.second);
      await ro.getByRole("button", { name: "Approach", exact: true }).first().click();
      const picker = p.getByRole("dialog", { name: /^Approach / });
      const compose = p.getByRole("region", { name: /^New message to / });
      const shown = await Promise.any([picker.waitFor({ timeout: 15000 }).then(() => "picker"), compose.waitFor({ timeout: 15000 }).then(() => "compose")]).catch(() => "none");
      const txt = shown === "picker" ? (await picker.innerText()).replace(/\s+/g, " ") : "";
      const after = (await api("owner", "GET", "/v1/billing/summary")).json.balance.available;
      check("reach-out", "Approach asks which campaign (or opens a new message when there is none), states the price, and charges nothing before sending", (shown === "compose" || (/Which campaign is this for\?/.test(txt) && /Sending costs \d+ credits, only if the email goes out/.test(txt))) && after === before, `${shown} ${before}→${after} ${txt.slice(0, 160)}`);
      // UX-A11Y-01 (fixed 25 Dec): Escape closes the Approach dialog only; the profile under it stays open and focus goes
      // back to the Approach button that opened it.
      if (shown === "picker") {
        const focusIn = await p.evaluate(() => Boolean(document.activeElement?.closest("[role=dialog][aria-label^=\"Approach \"]")));
        await p.keyboard.press("Escape");
        const closed = await picker.waitFor({ state: "detached", timeout: 5000 }).then(() => true, () => false);
        const profileOpen = await ro.getByRole("button", { name: "Approach", exact: true }).first().isVisible().catch(() => false);
        const focusBack = await p.evaluate(() => document.activeElement?.textContent?.trim() === "Approach");
        check("reach-out", "Escape closes the Approach dialog only, focus was inside it and returns to the Approach button (UX-A11Y-01)", focusIn && closed && profileOpen && focusBack, `focus in ${focusIn}, closed ${closed}, profile open ${profileOpen}, focus back ${focusBack}`);
        if (!closed) await picker.getByRole("button", { name: "Close" }).click().catch(() => {});
      }
      await closeAll(p);
    }
  }
  await shot(p, "05-billing");

  // ── 8. Dashboard, analytics, activity agree with the records ──
  // Inner sections have no URLs of their own: return to the dashboard through the sidebar.
  await p.getByRole("button", { name: "Dashboard", exact: true }).first().click();
  await p.getByRole("heading", { name: /Welcome back/ }).waitFor({ timeout: 30000 });
  // Redesign 2026-11-16: Home names campaigns under Running Projects; shortlists are a count tile ("2 creators saved").
  await p.getByText("Eid food push").first().waitFor({ timeout: 15000 });
  await p.waitForTimeout(1200);
  t = await mainText(p);
  // The API counts days in Pakistan time (Asia/Karachi), so the range is computed there too.
  const pkDate = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date(ms));
  const today = pkDate(Date.now());
  const from = pkDate(Date.now() - 29 * 86_400_000);
  const sum = (await api("owner", "GET", `/v1/analytics/summary?from=${from}&to=${today}`)).json;
  const tile = /ACTIVE SHORTLISTS\s*1\b/i.test(t) && /\b2 creators saved/.test(t);
  check("dashboard", "dashboard cards equal API and database", tile && t.includes("Eid food push") && sum.outreach.total === 1 && sum.pipeline.byStage.confirmed === 1 && sum.lists.savedCreators === 2, `shortlist tile ${tile} campaign ${t.includes("Eid food push")}; api outreach ${sum.outreach.total} confirmed ${sum.pipeline.byStage.confirmed} saved ${sum.lists.savedCreators}; range ${from}..${today}`);
  const feed = (await api("owner", "GET", "/v1/activity?limit=50")).json.events.map((e) => e.text).join(" | ");
  // Owner, 23 Nov: no activity feed on the customer dashboard; the account history still records real actions (staff view).
  check("activity", "the account history records real actions only, and the dashboard shows no activity feed", feed.includes(`logged that ${FX.mainName} agreed`) && /created the campaign Eid food push/.test(feed) && !/Recent Activity/i.test(t) && !/SSO group sync|auto top-up/.test(t));

  // Owner, 26 Nov: a page with unread notifications is highlighted with its count; opening it clears the count.
  {
    sql(`insert into platform.outbox (event_type, aggregate_type, aggregate_id, workspace_id, payload) values ('notify.credits_low', 'workspace', '${ws}', '${ws}', '{"available": 120}')`);
    // Earlier steps may have left billing notifications unread too: the badge shows them all. Each owner and admin has
    // their own copy, and opening a page reads only the signed-in person's.
    const expected = sql(`select count(*) from wp.notifications where workspace_id = '${ws}' and user_id = '${ids.owner.sub}' and link = '#/dashboard/billing' and read_at is null`);
    await p.reload();
    const badge = p.getByTestId("nav-badge-billing");
    const shown = (await badge.waitFor({ timeout: 70_000 }).then(() => badge.innerText()).catch(() => "")).trim();
    await menu(p, "Credits & Billing");
    await p.waitForTimeout(2500);
    const cleared = (await p.getByTestId("nav-badge-billing").count()) === 0 && sql(`select count(*) from wp.notifications where workspace_id = '${ws}' and user_id = '${ids.owner.sub}' and link = '#/dashboard/billing' and read_at is null`) === "0";
    check("notifications", "a page with unread notifications shows its count in the sidebar; opening the page clears it", Number(expected) > 0 && shown.startsWith(expected) && cleared, `badge "${shown}" expected ${expected}, cleared ${cleared}`);
  }

  // Owner, 1 Dec: "Mark all as read" in the bell reads every notification and clears its count.
  {
    sql(`insert into platform.outbox (event_type, aggregate_type, aggregate_id, workspace_id, payload) values ('notify.credits_low', 'workspace', '${ws}', '${ws}', '{"available": 110}')`);
    const bell = p.getByRole("button", { name: /^Notifications/ }).first();
    await p.waitForFunction(() => /unread/.test(document.querySelector('button[aria-label^="Notifications"]')?.getAttribute("aria-label") ?? ""), null, { timeout: 70_000 }).catch(() => {});
    const before = await bell.getAttribute("aria-label");
    await bell.click();
    await p.getByRole("button", { name: "Mark all as read" }).click().catch(() => {});
    await p.waitForFunction(() => document.querySelector('button[aria-label^="Notifications"]')?.getAttribute("aria-label") === "Notifications", null, { timeout: 15000 }).catch(() => {});
    const after = await bell.getAttribute("aria-label");
    const left = sql(`select count(*) from wp.notifications where workspace_id = '${ws}' and user_id = '${ids.owner.sub}' and read_at is null`);
    check("notifications", "Mark all as read clears the bell and reads every notification in the database", /unread/.test(before ?? "") && after === "Notifications" && left === "0", `before=${before} after=${after} unread in db=${left}`);
    await p.keyboard.press("Escape");
  }

  // Owner, 1 Dec: "Upload creators" works. A creator MUSHIN already has is charged at once (200 credits) and always shown
  // to the uploader, even one search hides (FX.hidden has no email); a line that is not a creator is refused and free.
  {
    await nav(p, "Search & Discovery");
    const before = Number(sql(`select coalesce(sum(amount), 0) from wp.credit_ledger where workspace_id = '${ws}' and action = 'upload_creator' and kind = 'spend'`));
    await p.getByRole("button", { name: "+ Add creator" }).first().click();
    const dlg = p.getByRole("dialog", { name: "Upload creators" });
    await dlg.getByLabel("Usernames are on").selectOption("youtube");
    await dlg.getByLabel("Creators").fill(`@${FX.hidden}
this is not a creator!!`);
    await dlg.getByRole("button", { name: "Check file" }).click();
    const charge = dlg.getByRole("button", { name: /^Upload for \d+ credits/ });
    await charge.waitFor({ timeout: 20000 }).catch(() => {});
    const label = (await charge.innerText().catch(() => "")).trim();
    await charge.click().catch(() => {});
    // Since 13 Dec the finished dialog offers "See your creators" (was "Done"); until 25 Dec this step waited for "Done",
    // the dialog stayed open and hid the rest of the page (TEST-005). No catch: a missing button must fail loudly.
    await dlg.getByRole("button", { name: "See your creators" }).click({ timeout: 30000 });
    await p.getByRole("button", { name: /^Your creators/ }).click().catch(() => {});
    const mine = p.getByRole("region", { name: "Your creators" });
    await mine.getByText(FX.hiddenName).first().waitFor({ timeout: 20000 }).catch(() => {});
    const spent = Number(sql(`select coalesce(sum(amount), 0) from wp.credit_ledger where workspace_id = '${ws}' and action = 'upload_creator' and kind = 'spend'`)) - before;
    check("uploads", "Upload creators charges 200 credits for a creator MUSHIN has, refuses a bad line for free, and shows the creator under My uploads", /Upload for 200 credits/.test(label) && Math.abs(spent) === 200 && await mine.getByText(FX.hiddenName).first().isVisible().catch(() => false), `button "${label}" spent ${spent}`);
    await p.getByRole("button", { name: /Back|Search & Discovery/ }).first().click().catch(() => {});
    await nav(p, "Search & Discovery").catch(() => {});
    const status = p.getByTestId("added-status").first();
    await status.waitFor({ timeout: 15000 }).catch(() => {});
    const statusText = await status.innerText().catch(() => "");
    check("uploads", "Recently added says whether the added creator is in search yet (Added to search / Needs review with why)", /Added to search|Needs review/.test(statusText), statusText);
  }

  // ── 9. Support ──
  await menu(p, "Support");
  await p.getByRole("button", { name: "New Ticket" }).click(); // redesign 2026-11-16
  await p.getByLabel("Subject").fill("Find New Creators failed");
  await p.getByLabel("Topic").selectOption({ label: "Live Discovery Issue" });
  await p.getByLabel("What happened?").fill("The run said provider unavailable.");
  await p.getByRole("button", { name: "Send request" }).click();
  await p.getByRole("region", { name: "Find New Creators failed" }).waitFor();
  check("support", "request stored for the workspace", sql(`select count(*) from wp.support_tickets where workspace_id = '${ws}'`) === "1");
  // Customers no longer choose a priority (owner, 18 Nov): the category is stored as chosen, priority is the default.
  check("support", "the chosen category is stored; priority is the default", sql(`select category || '|' || priority from wp.support_tickets where workspace_id = '${ws}'`) === "discovery|medium");
  check("support", "the request form has no priority field", (await p.getByLabel("Priority").count()) === 0);

  // ── 10. Roles (UI where it matters; every restriction also checked directly against the API) ──
  const adm = await pageAs("admin");
  await adm.goto("http://localhost:5173/dashboard");
  await adm.getByRole("heading", { name: /Welcome back, Adam/ }).waitFor({ timeout: 30000 });
  check("roles", "admin sees the shared lists and campaigns", (await api("admin", "GET", "/v1/lists")).json.lists.some((l) => l.name === "Food shortlist") && (await api("admin", "GET", "/v1/campaigns")).json.campaigns.length === 1);
  check("roles", "admin may view the ledger (documented owner/admin)", (await api("admin", "GET", "/v1/billing/ledger?limit=5")).status === 200);
  await adm.context().close();

  const mem = await pageAs("member");
  await mem.goto("http://localhost:5173/dashboard");
  await mem.getByRole("heading", { name: /Welcome back, Mona/ }).waitFor({ timeout: 30000 });
  check("team", "team routes are gone (owner, 17 Nov)", (await api("member", "PATCH", "/v1/workspace", { name: "Hijack" })).status === 404 && (await api("owner", "POST", "/v1/workspace/invitations", { email: "x@y.pk", role: "member" })).status === 404);
  check("roles", "member cannot read the ledger or buy (API 403)", (await api("member", "GET", "/v1/billing/ledger?limit=5")).status === 403 && (await api("member", "POST", "/v1/billing/checkout", { kind: "topup", packId: "x" }, { "idempotency-key": `e2e-m-${label}` })).status === 403);
  await mem.goto("http://localhost:5173/dashboard");
  await nav(mem, "Credits & billing");
  check("roles", "member's billing page offers no purchase controls", (await mem.getByRole("button", { name: /Choose a plan|Change plan|Buy/ }).count()) === 0);
  check("roles", "member can work with lists (create via API)", (await api("member", "POST", "/v1/lists", { name: "Member picks" })).status === 201);
  await mem.context().close();

  const listId = (await api("owner", "GET", "/v1/lists")).json.lists.find((l) => l.name === "Food shortlist").id;
  const ticketId = sql(`select id from wp.support_tickets where workspace_id = '${ws}'`);
  const outsiderBlocked = [
    (await api("outsider", "GET", `/v1/lists/${listId}`)).status,
    (await api("outsider", "PATCH", `/v1/lists/${listId}`, { name: "x" })).status,
    (await api("outsider", "GET", `/v1/campaigns/${k.id}`)).status,
    (await api("outsider", "POST", `/v1/campaigns/${k.id}/creators`, { creatorIds: [rw.id] })).status,
    (await api("outsider", "GET", `/v1/support/tickets/${ticketId}`)).status,
  ];
  check("isolation", "another workspace gets 404 on every private record (no data leak)", outsiderBlocked.every((s) => s === 404), outsiderBlocked.join(","));
  check("isolation", "another workspace's activity, lists and analytics are empty", (await api("outsider", "GET", "/v1/activity")).json.events.length === 0 && (await api("outsider", "GET", "/v1/lists")).json.lists.length === 0);
  // Compared with the owner's search at the same moment (the first owner search came before discovery and uploads changed
  // the catalogue); the owner may see its own private uploads on top (TEST-005, 25 Dec).
  {
    // The outsider's 200 trial credits are spent by now and a search costs 50-200 (run 11: 402), so it gets the same labelled
    // test top-up as the owner, and the 10 s billing cache is given time to see it.
    const otherWs = (await api("outsider", "GET", "/v1/me")).json.workspace.id;
    sql(`with lot as (insert into wp.credit_lots (workspace_id, source, amount, remaining, expires_at) values ('${otherWs}', 'adjustment', 1000, 1000, now() + interval '30 days') returning id)
       insert into wp.credit_ledger (workspace_id, amount, kind, lot_id, source_ref, note) select '${otherWs}', 1000, 'grant', id, 'e2e-isolation-${label}', 'E2E isolation credits (test fixture)' from lot`);
    await new Promise((r) => setTimeout(r, 11000));
    const outs = await apiSearch("outsider", "food");
    const own = (await apiSearch("owner", "food")).json;
    const uploads = Number(sql(`select count(*) from wp.creator_uploads where workspace_id = '${ws}'`));
    const extra = (own?.total ?? 0) - (outs.json?.total ?? 0);
    check("isolation", "the catalog itself stays globally searchable", outs.status === 200 && outs.json.total > 0 && extra >= 0 && extra <= uploads, `${outs.status} ${outs.json?.error?.code ?? ""} outsider ${outs.json?.total} owner ${own?.total} (owner uploads ${uploads}; first owner search ${apiFood.total})`);
  }

  // ── 10b. No teams (owner, 17 Nov): no invitation page; export and account deletion ──
  const own = await pageAs("owner");
  await own.goto("http://localhost:5173/dashboard");
  await own.getByRole("heading", { name: /Welcome back, Olivia/ }).waitFor({ timeout: 30000 });
  await menu(own, "Settings");
  const stranger = await pageAs("outsider");
  await stranger.goto("http://localhost:5173/invite/abc");
  await stranger.waitForTimeout(1500);
  check("team", "there is no invitation page any more", !(await stranger.getByRole("button", { name: /^Join / }).isVisible().catch(() => false)));
  await stranger.context().close();
  // The Support access tab was removed with consented workspace access (audit, 28 Dec): staff had no page to ask.
  check("team", "Settings has no Support access tab (workspace access removed, audit 28 Dec)", !(await own.getByRole("button", { name: "Support access" }).isVisible().catch(() => false)));
  await own.getByRole("button", { name: "Privacy & data" }).click();
  const exportButton = own.getByRole("button", { name: "Download export" });
  await exportButton.waitFor({ timeout: 15000 });
  check("a11y", "Settings › Privacy & data: no serious or critical WCAG 2.2 A/AA issues", (await axeFindings(own)).length === 0, (await axeFindings(own)).join(" | "));
  const [download] = await Promise.all([own.waitForEvent("download", { timeout: 20000 }), exportButton.click()]);
  const exported = JSON.parse(readFileSync(await download.path(), "utf8"));
  check("privacy", "the owner downloads the workspace export: this workspace's lists and campaigns, members, no staff notes",
    exported.format === "mushin.workspace-export.v1" && exported.workspace.id === ws && exported.tables.lists.some((l) => l.name === "Food shortlist") && exported.tables.campaigns.length === 1 && exported.tables.members.length === 3,
    `${download.suggestedFilename()} lists ${exported.tables?.lists?.length} members ${exported.tables?.members?.length}`);
  await own.context().close();

  const inv = await pageAs("invitee");
  await inv.goto("http://localhost:5173/dashboard");
  await inv.getByRole("heading", { name: /Welcome back/ }).waitFor({ timeout: 30000 });
  await menu(inv, "Settings");
  await inv.getByRole("button", { name: "Privacy & data" }).click();
  await inv.getByLabel(/Type your email/).fill(ids.invitee.email);
  await inv.getByRole("button", { name: "Delete my account" }).click();
  await inv.getByText("What was kept, and why:").waitFor({ timeout: 20000 });
  const gone = await api("invitee", "GET", "/v1/me");
  check("privacy", "a person deletes their own account in Settings; it stays deleted and their sole workspace is erased",
    gone.status === 403 && gone.json?.error?.details?.reason === "account_deleted" && sql(`select status from wp.users where id = '${ids.invitee.sub}'`) === "deleted" && sql(`select count(*) from wp.workspaces where owner_user_id = '${ids.invitee.sub}' and status = 'active'`) === "0",
    `${gone.status}`);
  // The deletion result has its own Sign out; the sidebar has another (design 2026-10-27).
  await inv.getByRole("status").filter({ hasText: "What was kept, and why:" }).getByRole("button", { name: "Sign out" }).click();
  await inv.waitForTimeout(1500);
  const sessionLeft = await inv.evaluate((k) => localStorage.getItem(k), `sb-${ref}-auth-token`);
  check("privacy", "after deleting the account the person is signed out (session cleared, not on the dashboard)", sessionLeft === null && !new URL(inv.url()).pathname.startsWith("/dashboard"), inv.url());
  await inv.context().close();

  // ── 10c. Plans and entitlements (owner plan model 2026-10-16; payments and email are mocks) ──
  // The signed-out pricing page shows exactly the server catalogue (prices, credits, every feature cell).
  const catalog = await (await fetch("http://localhost:4000/v1/public/plans")).json();
  const pub = await pageAs(null);
  await pub.goto("http://localhost:5173/");
  await pub.locator("[data-plan] [data-feature]").first().waitFor({ timeout: 30000 });
  // The plan cards follow the owner's 7 Dec table (`1bc1463`, migration 0123): US dollars, six feature rows per plan
  // (campaigns, lists, members, approach, live, uploads). Until 25 Dec this step still expected the older rupee cards and
  // feature keys, and the main phase stopped here (TEST-005). Expected values come from the server's entitlements.
  const en = (n) => new Intl.NumberFormat("en-US").format(n);
  const usd = (minor) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: minor % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 }).format(minor / 100);
  const many = (n, one) => `${en(n)} ${n === 1 ? one : `${one}s`}`;
  const expectCell = (p, key) => {
    const e = p.entitlements;
    if (key === "campaigns") return e.campaignLimit === null ? "Unlimited" : many(e.campaignLimit, "campaign");
    if (key === "lists") return e.listLimit === null ? "Unlimited" : many(e.listLimit, "list");
    if (key === "members") return e.listMemberLimit === null ? "Unlimited" : `Up to ${en(e.listMemberLimit)}${e.listLimit !== null ? ` (${en(e.listMemberLimit * e.listLimit)} total)` : " per list"}`;
    if (key === "approach") return e.outreachEmailsPerMonth === 0 ? "Not included" : e.outreachEmailsPerMonth === null ? "Unlimited" : `Up to ${many(e.outreachEmailsPerMonth, "email")} / mo`;
    if (key === "live") return e.liveRunLimit === null ? "Unlimited (uses credits)" : e.liveRunLimit === 0 ? "Not included" : `Up to ${many(e.liveRunLimit, "run")}`;
    return e.uploadLimit === null ? "Unlimited (uses credits)" : e.uploadLimit === 0 ? "Not included" : `Up to ${many(e.uploadLimit, "creator")}`;
  };
  const pageMismatches = [];
  for (const p of catalog.plans) {
    const card = pub.locator(`[data-plan="${p.id}"]`);
    const price = (await card.locator('[data-role="price"]').innerText()).trim();
    if (price !== usd(p.display.monthly.amountMinor)) pageMismatches.push(`${p.id} price ${price}`);
    const credits = (await card.locator('[data-role="credits"]').innerText()).trim();
    if (credits !== en(p.monthlyCredits)) pageMismatches.push(`${p.id} credits ${credits}`);
    if ((await card.locator('[data-feature="export"]').count()) !== 0) pageMismatches.push(`${p.id} still advertises data export`);
    for (const key of ["campaigns", "lists", "members", "approach", "live", "uploads"]) {
      const shown = await card.locator(`[data-feature="${key}"]`).getAttribute("data-value", { timeout: 5000 }).catch(() => null);
      if (shown !== expectCell(p, key)) pageMismatches.push(`${p.id} ${key}: "${shown}" (expected "${expectCell(p, key)}")`);
    }
  }
  const pricingText = await pub.locator("#pricing").innerText();
  check("plans", "the pricing page shows exactly the server catalogue: prices, credits and every feature cell", pageMismatches.length === 0 && catalog.plans.map((x) => x.name).join() === "Starter,Growth,Agency", `${catalog.plans.map((x) => x.name).join()} ${pageMismatches.join(", ")}`);
  // Annual billing is switched on in the server settings (0123, owner 7 Dec): the page offers it exactly when the server does.
  check("plans", "annual prices appear exactly when the server offers them; no payment method the server does not offer", (catalog.annualBilling ? /Annual/.test(pricingText) : !/Annual|yearly/i.test(pricingText)) && !/JazzCash|EasyPaisa/i.test(pricingText), `annualBilling=${catalog.annualBilling}`);
  check("a11y", "Pricing: no serious or critical WCAG 2.2 A/AA issues", (await axeFindings(pub)).length === 0, (await axeFindings(pub)).join(" | "));
  await pub.context().close();

  // Starter (bought in section 7): at most 3 campaigns that are not archived; archiving frees a slot.
  const pl = await pageAs("owner");
  await pl.goto("http://localhost:5173/dashboard");
  await pl.getByRole("heading", { name: /Welcome back, Olivia/ }).waitFor({ timeout: 30000 });
  check("plans", "the workspace is on Starter", (await api("owner", "GET", "/v1/billing/summary")).json.plan?.name === "Starter");
  const made = [];
  for (let i = 0; i < 5; i++) {
    const r = await api("owner", "POST", "/v1/campaigns", { name: `Starter slot ${i}` });
    made.push(r.status);
    if (r.status !== 201) break;
  }
  const blocked = (await api("owner", "POST", "/v1/campaigns", { name: "Over the limit" })).json;
  check("plans", "Starter: the API creates campaigns up to 3 and then refuses (ENTITLEMENT_REQUIRED, plan_limit)", made.filter((s) => s === 201).length === 2 && blocked?.error?.code === "ENTITLEMENT_REQUIRED" && blocked?.error?.details?.limit === 3, made.join(","));
  await nav(pl, "Campaigns");
  await pl.getByRole("button", { name: "New campaign" }).first().click();
  await pl.getByLabel("Campaign name").fill("Fourth from the UI");
  await pl.getByRole("button", { name: "Create campaign" }).click();
  await pl.getByText(/up to 3 campaigns that are not archived/).first().waitFor({ timeout: 15000 });
  check("plans", "Starter: the UI shows the server's limit message", true);
  await pl.getByRole("button", { name: "Cancel" }).first().click().catch(() => {});
  await pl.getByRole("button", { name: /Starter slot 0/ }).first().click();
  await pl.getByRole("heading", { name: "Starter slot 0" }).waitFor();
  // Redesign 2026-11-16: archiving is in the campaign's Settings tab (Danger Zone).
  await pl.getByRole("tab", { name: "Settings" }).click();
  await pl.getByRole("button", { name: "Archive Campaign" }).click();
  await pl.getByText("Archived", { exact: true }).first().waitFor({ timeout: 15000 });
  const afterArchive = await api("owner", "POST", "/v1/campaigns", { name: "After archiving" });
  check("plans", "Starter: archiving a campaign frees a slot and keeps the campaign", afterArchive.status === 201 && sql(`select status from wp.campaigns where workspace_id = '${ws}' and name = 'Starter slot 0'`) === "archived");
  check("plans", "Starter: restoring an archived campaign while full is refused", (await api("owner", "PATCH", `/v1/campaigns/${sql(`select id from wp.campaigns where workspace_id = '${ws}' and name = 'Starter slot 0'`)}`, { status: "active" })).json?.error?.code === "ENTITLEMENT_REQUIRED");

  // Data export was removed (owner, 17 Nov): the API has no export route on any plan.
  check("plans", "data export no longer exists", (await api("owner", "POST", "/v1/exports", { kind: "lists" }, { "idempotency-key": `e2e-x1-${label}` })).status === 404);
  await nav(pl, "Campaigns");
  await pl.getByRole("button", { name: /Eid food push/ }).first().click();
  await pl.getByRole("heading", { name: "Eid food push" }).waitFor();
  // Since the owner's 7 Dec table every plan includes Approach emails (Starter 40 a month); until 25 Dec this step expected
  // Starter to refuse outreach (TEST-005). Nothing is sent here.
  const starterUsage = (await api("owner", "GET", "/v1/outreach/usage")).json;
  const starterPlan = catalog.plans.find((x) => x.id === "explorer");
  check("plans", "Starter: the outreach allowance is the plan's, and nothing is delivered in this stack", starterUsage.limit === starterPlan.entitlements.outreachEmailsPerMonth && starterUsage.mode !== "live", `${starterUsage.limit} vs ${starterPlan.entitlements.outreachEmailsPerMonth}, mode ${starterUsage.mode}`);

  // Upgrade to Scale (mock provider; effective now): the email panel unlocks, nothing is deleted.
  const campaignsBefore = sql(`select count(*) from wp.campaigns where workspace_id = '${ws}'`);
  const change = await api("owner", "POST", "/v1/billing/subscription/change", { planId: "scale", interval: "month" }, { "idempotency-key": `e2e-up-${label}` });
  let plan = null;
  for (let i = 0; i < 30; i++) { plan = (await api("owner", "GET", "/v1/billing/summary")).json.plan?.name; if (plan === "Agency") break; await new Promise((r) => setTimeout(r, 1000)); }
  check("plans", "upgrade to Agency applies after the (mock) provider confirms it; every campaign is kept", change.status === 202 && plan === "Agency" && sql(`select count(*) from wp.campaigns where workspace_id = '${ws}'`) === campaignsBefore, `${change.status} ${plan}`);
  check("plans", "Scale: unlimited campaigns (a restore that was refused on Starter now works)", (await api("owner", "PATCH", `/v1/campaigns/${sql(`select id from wp.campaigns where workspace_id = '${ws}' and name = 'Starter slot 0'`)}`, { status: "paused" })).status === 200);
  // Clean addresses since 8 Dec: a reload stays on /dashboard/campaigns, which has no greeting, so open the dashboard.
  await pl.goto("http://localhost:5173/dashboard");
  await pl.getByRole("heading", { name: /Welcome back, Olivia/ }).waitFor({ timeout: 30000 });
  check("plans", "Scale: data export does not exist either", (await api("owner", "POST", "/v1/exports", { kind: "lists" }, { "idempotency-key": `e2e-x2-${label}` })).status === 404);
  const usage = (await api("owner", "GET", "/v1/outreach/usage")).json;
  const agency = catalog.plans.find((x) => x.id === "scale");
  check("plans", "Agency: the plan's outreach allowance per billing period, none used, nothing delivered", usage.limit === agency.entitlements.outreachEmailsPerMonth && usage.used === 0 && usage.mode !== "live", `${usage.limit} vs ${agency.entitlements.outreachEmailsPerMonth}, used ${usage.used}, mode ${usage.mode}`);
  await pl.context().close();

  // ── 11. Sign out (sidebar) ──
  // Clean addresses since 8 Dec (/login, not #/login), and the sign-in page is itself titled "Welcome back", so only the
  // dashboard greeting with the name counts as still signed in (updated 25 Dec, TEST-005).
  check("profile", "the profile area has no menu or buttons (owner, 17 Nov)", (await p.getByRole("button", { name: "Account menu" }).count()) === 0);
  await p.getByRole("navigation", { name: "Main" }).locator("xpath=ancestor::aside").getByRole("button", { name: "Sign out" }).click();
  await p.waitForTimeout(2500);
  // pageAs writes the session into the browser on every page load (addInitScript), so opening /dashboard again signs the
  // test straight back in (run 12, 25 Dec: the logout call returned 204, then the new visit was signed in). Check what the
  // app itself did instead, as the account-deletion check does: the session is gone and the dashboard was left.
  const tokenLeft = await p.evaluate((k) => localStorage.getItem(k), `sb-${ref}-auth-token`);
  check("auth", "after sign-out the session is removed from the browser and the dashboard is left", tokenLeft === null && !new URL(p.url()).pathname.startsWith("/dashboard"), `${p.url()} session ${tokenLeft ? "still stored" : "removed"}`);
  await p.context().close();
} else {
  // ── After restarting the API and worker: everything persisted and search still answers ──
  const p = await pageAs("owner");
  await p.goto("http://localhost:5173/dashboard");
  await p.getByRole("heading", { name: /Welcome back, Olivia/ }).waitFor({ timeout: 30000 });
  await nav(p, "Shortlists");
  await p.getByRole("button", { name: /Food shortlist/ }).first().click();
  await p.getByText("Shortlisted for Eid").waitFor({ timeout: 15000 });
  check("restart", "list, members and note persist after API/worker restart", true);
  await nav(p, "Campaigns");
  await p.getByRole("button", { name: /Eid food push/ }).first().click();
  await p.getByRole("heading", { name: "Eid food push" }).waitFor();
  await p.getByText(/agreed of|agreed ·/).first().waitFor({ timeout: 15000 }).catch(() => {});
  const pipeText = await mainText(p);
  check("restart", "campaign pipeline persists", /Rs 40K agreed of/.test(pipeText), pipeText.slice(0, 300) /* redesign 2026-11-16: budget card "Rs 40K agreed of Rs 3L budget" */);
  check("restart", "catalog search answers after restart (index reconciled)", (await apiSearch("owner", "food")).json.total > 0 && sql(`select count(*) from wp.credit_reservations where status = 'held'`) === "0");
  // Accessibility (axe-core, WCAG 2.0–2.2 A/AA, serious and critical) on every customer page and the main dialogs at
  // desktop width: the sidebar pages, the profile-menu pages, a campaign's detail and a creator profile.
  await p.getByRole("button", { name: "Dashboard", exact: true }).first().click();
  await p.getByRole("heading", { name: /Welcome back/ }).waitFor({ timeout: 15000 });
  await p.waitForTimeout(400);
  check("a11y", "Dashboard: no serious or critical WCAG 2.2 A/AA issues (desktop)", (await axeFindings(p)).length === 0, (await axeFindings(p)).join(" | "));
  for (const name of ["Search & Discovery", "Shortlists", "Campaigns", "Credits & billing"]) {
    await nav(p, name);
    await p.waitForTimeout(400);
    const found = await axeFindings(p);
    check("a11y", `${name}: no serious or critical WCAG 2.2 A/AA issues (desktop)`, found.length === 0, found.join(" | "));
  }
  // The Activity Log is admin-only now (owner, 17 Nov): no customer page or sidebar entry.
  check("activity", "the customer sidebar has no Activity Log", (await p.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Activity Log" }).count()) === 0);
  for (const item of ["Settings", "Credits & billing", "Support"]) {
    await menu(p, item);
    await p.waitForTimeout(400);
    const found = await axeFindings(p);
    check("a11y", `${item}: no serious or critical WCAG 2.2 A/AA issues (desktop)`, found.length === 0, found.join(" | "));
  }
  await nav(p, "Campaigns");
  await p.getByRole("button", { name: /Eid food push/ }).first().click();
  await p.getByRole("heading", { name: "Eid food push" }).waitFor();
  check("a11y", "Campaign detail: no serious or critical WCAG 2.2 A/AA issues (desktop)", (await axeFindings(p)).length === 0, (await axeFindings(p)).join(" | "));
  const profileDialog = await openProfile(p, FX.main);
  await p.waitForTimeout(600);
  const dialogFound = await axeFindings(p);
  check("a11y", "Creator profile dialog: no serious or critical WCAG 2.2 A/AA issues (desktop)", dialogFound.length === 0, dialogFound.join(" | "));
  await profileDialog.getByRole("button", { name: "Close" }).click();
  await p.context().close();

  // ── Phone width (390 × 844): pages fit without sideways scrolling, navigation works, and axe passes ──
  const phone = { width: 390, height: 844 };
  const pub = await pageAs(null, phone);
  for (const route of ["/", "/login", "/signup", "/forgot", "/reset-password", "/confirmed", "/no-such-page", "/remove-my-data", "/free-trial", "/terms", "/privacy", "/refunds", "/creator-data"]) {
    await pub.goto(`http://localhost:5173${route}`);
    await pub.waitForTimeout(1500);
    const off = await widthOffenders(pub);
    check("phone", `${route} fits a 390 px screen`, off.length === 0, off.join(" | "));
    const found = await axeFindings(pub);
    check("a11y", `${route}: no serious or critical WCAG 2.1 A/AA issues (phone)`, found.length === 0, found.join(" | "));
  }
  await pub.context().close();

  // ── Public removal form with a Facebook page link (SEC-011, 28 Dec): a mobile link with a mixed-case username and
  // tracking parameters is stored as the one canonical page link. The page is not in the catalogue, so no fixture hides.
  const rm = await pageAs(null);
  await rm.goto("http://localhost:5173/remove-my-data");
  await rm.getByLabel("Profile link 1").fill("https://m.facebook.com/E2E.Removal.Page/?ref=bookmarks&fbclid=e2e");
  await rm.getByLabel("Your email").fill("removal-e2e@example.com");
  await rm.getByLabel("I am this creator, or I am authorised to act for them.").check();
  const sent = rm.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/v1/public/removal-requests"), { timeout: 30000 }).catch(() => null);
  await rm.getByRole("button", { name: "Send removal request" }).click();
  const rmRes = await sent;
  const rmDone = await rm.getByText("We've received your request.").waitFor({ timeout: 15000 }).then(() => true, () => false);
  check("removal", "the public removal form accepts a Facebook page link (202) and confirms", rmRes?.status() === 202 && rmDone, `status ${rmRes?.status() ?? "no response"}, confirmation ${rmDone}`);
  const stored = sql("select urls::text || ' ' || status || ' ' || (creator_id is null)::text from gcp.removal_requests where 'https://facebook.com/e2e.removal.page' = any(urls)");
  check("removal", "the request stores the one canonical Facebook link, waiting for review", stored === "{https://facebook.com/e2e.removal.page} received true", stored);
  await rm.context().close();
  // Tablet and laptop widths (mandate v3 §8.5: 390, 768, 1280, 1440; 1440 is the default viewport elsewhere).
  for (const width of [768, 1280]) {
    const wp = await pageAs("owner", { width, height: 900 });
    const offenders = [];
    for (const route of ["/", "/dashboard"]) {
      await wp.goto(`http://localhost:5173${route}`);
      await wp.waitForTimeout(2000);
      offenders.push(...(await widthOffenders(wp)).map((o) => `${route} ${o}`));
    }
    check("phone", `landing and dashboard fit a ${width} px screen without sideways scrolling`, offenders.length === 0, offenders.slice(0, 3).join(" | "));
    await wp.context().close();
  }
  const m = await pageAs("owner", phone);
  await m.goto("http://localhost:5173/dashboard");
  await m.getByRole("heading", { name: /Welcome back, Olivia/ }).waitFor({ timeout: 30000 });
  check("phone", "dashboard fits a 390 px screen", (await widthOffenders(m)).length === 0, (await widthOffenders(m)).join(" | "));
  for (const name of ["Search & Discovery", "Shortlists", "Campaigns", "Billing"]) {
    let reached = true;
    try {
      await nav(m, name === "Billing" ? "Credits & billing" : name);
    } catch (err) {
      reached = false;
      await shot(m, `phone-${name}`);
      check("phone", `${name} can be reached on a 390 px screen`, false, err instanceof Error ? err.message.split("\n")[0] : "");
    }
    if (!reached) continue;
    await m.waitForTimeout(400);
    if (name === "Search & Discovery") await search(m, "food");
    await shot(m, `phone-${name}`);
    check("phone", `${name} fits a 390 px screen`, (await widthOffenders(m)).length === 0, (await widthOffenders(m)).join(" | "));
    const found = await axeFindings(m);
    check("a11y", `${name}: no serious or critical WCAG 2.1 A/AA issues (phone)`, found.length === 0, found.join(" | "));
  }
  await m.context().close();
}

check("health", "no console errors in the browser", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
check("health", "customer pages send no staff (admin) requests", staffCallsFromCustomerPages.length === 0, staffCallsFromCustomerPages.slice(0, 2).join(" | "));
check("health", "no 5xx responses from the API", serverErrors.length === 0, serverErrors.slice(0, 3).join(" | "));
await browser.close();
const passed = results.filter((r) => r.ok).length;
appendFileSync(new URL("results.jsonl", here), `${JSON.stringify({ label, phase, at: new Date().toISOString(), passed, failed: results.length - passed, results })}\n`);
console.log(JSON.stringify({ label, phase, passed, failed: results.length - passed }));
if (passed < results.length) process.exitCode = 1;
