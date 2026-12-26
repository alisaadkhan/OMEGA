/* global process, console, document, URL, setTimeout, fetch -- Node script driving a browser */
// Staff portal smoke at /_omega_ (local only, mushin_e2e_team): password + authenticator sign-in through the UI for a Super Admin
// and a Support account, every console section each role is offered, role limits in the UI and the API, axe-core
// (WCAG 2.2 A/AA, serious and critical) on each section, and no 5xx. Passkeys were removed (owner, 9 Dec).  Usage: node journey.mjs <label>
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { generate } from "otplib";
import { roleMatrix } from "./role-matrix.mjs";

const label = process.argv[2] ?? "staff";
const out = process.env.E2E_STAFF_OUT ?? join(tmpdir(), "mushin-e2e-staff");
mkdirSync(out, { recursive: true });
const staff = JSON.parse(readFileSync(join(out, "staff.json"), "utf8"));
const APP = "http://localhost:5174";
// Read-only checks in this run's disposable database (mushin_e2e_team).
const PSQL = join(process.env.PG_BIN ?? "", process.platform === "win32" ? "psql.exe" : "psql");
const sql = (q) => execFileSync(PSQL, ["-h", "localhost", "-p", process.env.E2E_PG_PORT ?? "54330", "-U", "postgres", "-d", "mushin_e2e_team", "-Atc", q], { encoding: "utf8" }).trim();
const API = "http://localhost:4100";
// Browser driver and axe-core come from the customer harness's local install (scripts/e2e-customer: npm install).
const harness = createRequire(new URL("../e2e-customer/package.json", import.meta.url));
const { chromium } = harness("playwright-core");
const AXE = readFileSync(harness.resolve("axe-core/axe.min.js"), "utf8");
const results = [];
const check = (area, name, ok, detail = "") => {
  results.push({ area, name, ok, detail: String(detail).slice(0, 300) });
  console.log(ok ? "PASS" : "FAIL", "|", area, "|", name, detail ? `| ${String(detail).slice(0, 200)}` : "");
};
async function axeFindings(p) {
  if (!(await p.evaluate(() => typeof globalThis.axe !== "undefined"))) await p.addScriptTag({ content: AXE });
  return p.evaluate(async () => {
    const r = await globalThis.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"] } });
    // The offending element's markup is captured in the same pass: a toast can be gone a moment later.
    return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id} (${v.nodes.length}) ${v.nodes.map((n) => n.html.slice(0, 160)).join(" ; ")}`);
  });
}
// A code is accepted once (replay protection), so each sign-in waits for a fresh 30-second step. The API also allows 5
// sign-in calls per address per minute (rate-limit "auth" bucket); a sign-in is two calls (password, code), so before
// each one the journey waits until both fit, or three sign-ins 30 s apart trip the limit (seen 2026-11-15).
const signInCalls = [];
const nextStep = async () => {
  for (;;) {
    while (signInCalls.length && Date.now() - signInCalls[0] > 62_000) signInCalls.shift();
    if (signInCalls.length <= 3) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  await new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 1500));
  signInCalls.push(Date.now(), Date.now());
};
async function apiToken(who) {
  await nextStep();
  const login = await fetch(`${API}/admin/v1/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: staff[who].email, password: staff[who].password, captchaToken: "XXXX.DUMMY.TOKEN.XXXX" }) });
  const { challengeToken } = await login.json();
  const totp = await fetch(`${API}/admin/v1/auth/totp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ challengeToken, code: await generate({ secret: staff[who].totpSecret }) }) });
  return (await totp.json()).accessToken;
}

// A free-trial form as a signed-in customer sends it from the website (Trials "Open form" and the bell use it).
const trialToken = JSON.parse(readFileSync(join(out, "identities.json"), "utf8")).trial.token;
await fetch(`${API}/v1/public/trial-requests`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${trialToken}` }, body: JSON.stringify({ email: "owner@e2e-trial-brand.pk", businessName: "E2E Trial Brand", callbackWindow: "evening", useCase: "Find food creators in Lahore", consent: true, captchaToken: "XXXX.DUMMY.TOKEN.XXXX" }) }).catch(() => {});
// A bank transfer receipt (owner, 8 Dec), sent the way the Billing page sends it, for Subscriptions to show.
const receiptPng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const receiptSent = await fetch(`${API}/v1/billing/bank-transfers`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${trialToken}`, "idempotency-key": `e2e-receipt-${Date.now()}` }, body: JSON.stringify({ kind: "subscription", planId: "growth", interval: "month", imageType: "image/png", imageBase64: receiptPng, payerReference: "E2E-TRX-1" }) }).then((r) => r.status, () => 0);
// Creator portal (Stage 2): two creators claim listed Instagram profiles and send a screenshot of the account's own
// settings, through the real customer routes; the console decides them below (one approved, one rejected).
const people = JSON.parse(readFileSync(join(out, "identities.json"), "utf8"));
const cApi = async (who, method, path, body) => {
  const r = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${people[who].token}`, "content-type": "application/json", ...(method === "GET" ? {} : { "idempotency-key": `e2e-${who}-${Date.now()}-${Math.random()}` }) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const pendingClaims = {};
let contactBio = 0;
for (const [who, handle] of [["creatorA", "fxlahorebridal"], ["creatorB", "fxlahorestyle"]]) {
  await cApi(who, "GET", "/v1/me");
  const { agreementVersion } = (await cApi(who, "GET", "/v1/creator/studio")).json ?? {};
  const account = await cApi(who, "POST", "/v1/creator/account", { agreementVersion });
  const start = await cApi(who, "POST", "/v1/creator/claims", { url: `https://www.instagram.com/${handle}/`, relationship: "owner" });
  const shot = await cApi(who, "POST", `/v1/creator/claims/${start.json?.claim?.id}/screenshot`, { image: `data:image/png;base64,${receiptPng}` });
  pendingClaims[who] = { id: start.json?.claim?.id, handle, steps: `${account.status}/${start.status}/${shot.status}`, state: shot.json?.claim?.state };
}
check("claims", "two creators claim listed profiles and send screenshots: both wait for a person", Object.values(pendingClaims).every((c) => c.state === "pending_review"), JSON.stringify(pendingClaims));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: false, args: ["--headless=new"] /* Chrome 132+ has no --headless=old, which playwright-core 1.48 asks for */ });
const serverErrors = [];
const pageErrors = [];
const coverageCards = {};
// Owner, 30 Nov: Support sees Overview, Users, Tickets, Creator Checks, Reported Profiles, Trials, Stats and Settings.
const ADMIN_ONLY = ["Subscriptions", "YouTube Creators", "Staff Team", "Activity Log", "Outreach", "Emails",
  // Stage 3 (CP-5): the escrow marketplace queues are Admin+ (money decisions inside them are CEO with two-factor).
  "Escrow & Deposits", "Payouts & Holds", "Disputes", "Reviews", "Marketplace Policy"];
// Stage 2 (CP-4): Creator Claims, Demographics and Contact Sharing are offered to every role (Contact Sharing decisions are Admin+).
const EVERYONE = ["Overview", "Users", "Tickets", "Creator Checks", "Reported Profiles", "Trials", "Stats & Usage", "Settings", "Creator Claims", "Demographics", "Contact Sharing"];
const nav = (p) => p.getByRole("navigation", { name: "Staff portal" });

// Staff portal (owner, 22 Nov): staff sign in only at /_omega_; the old #/staff and #/admin links show not found.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const p = await ctx.newPage();
  await p.goto(`${APP}/_omega_`);
  await p.getByRole("heading", { name: "Staff Sign In" }).waitFor({ timeout: 30000 });
  check("portals", "/_omega_ opens the staff sign-in, marked staff only", await p.getByText("Staff Only", { exact: true }).isVisible());
  const oldLinks = [];
  for (const h of ["#/staff/login", "#/admin/login", "#/admin"]) {
    await p.goto(`${APP}/${h}`);
    await p.waitForTimeout(1500);
    if (await p.getByLabel("Work Email").isVisible().catch(() => false)) oldLinks.push(h);
  }
  check("portals", "the old #/staff and #/admin links no longer open a staff sign-in", oldLinks.length === 0, oldLinks.join(", "));
  await ctx.close();
}

for (const who of ["super1", "support"]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const p = await ctx.newPage();
  p.on("response", (r) => { if (r.status() >= 500) serverErrors.push(`${who} ${r.status()} ${r.url()}`); });
  p.on("pageerror", (e) => pageErrors.push(`${who}: ${e.message}`));
  await p.goto(`${APP}/_omega_`);
  await p.getByLabel("Work Email").waitFor({ timeout: 30000 });
  if (who === "super1") { const f = await axeFindings(p); check("a11y", "Staff sign-in page: no serious or critical WCAG 2.2 A/AA issues", f.length === 0, f.join(" | ")); }
  await nextStep();
  await p.getByLabel("Work Email").fill(staff[who].email);
  await p.getByLabel("Password", { exact: true }).fill(staff[who].password);
  await p.getByRole("button", { name: "Sign In", exact: true }).click();
  // Seeded accounts have two-factor on, so the code is asked for in a second step (0094).
  await p.getByLabel("6-Digit Authenticator Code").waitFor({ timeout: 20000 });
  await p.getByLabel("6-Digit Authenticator Code").fill(await generate({ secret: staff[who].totpSecret }));
  await p.getByRole("button", { name: "Verify Code", exact: true }).click();
  await nav(p).waitFor({ timeout: 30000 });
  const role = staff[who].role === "super_admin" ? "Super Admin" : "Support";
  // The top role is labelled "CEO" in the console (owner, 25 Nov); the server role stays super_admin.
  const shown = staff[who].role === "super_admin" ? "CEO" : "Support";
  check("staff", `${role} signs in with password and authenticator code`, await p.getByText(shown, { exact: true }).first().isVisible());
  // Each role lands on its own workspace (owner directive 2026-11-15 §2): Support on the support queue, admins on the overview.
  const landing = who === "support" ? "Tickets" : "Overview";
  await p.getByRole("heading", { name: landing, level: 1 }).waitFor({ timeout: 20000 }).catch(() => {});
  check("portals", `${role} lands on ${landing} after signing in`, await p.getByRole("heading", { name: landing, level: 1 }).isVisible().catch(() => false));
  if (who === "support") await nav(p).getByRole("button", { name: "Overview", exact: true }).click();
  const card = p.getByRole("region", { name: "Creator eligibility coverage" });
  await card.getByText(/creators in the search catalogue qualify/).waitFor({ timeout: 20000 }).catch(() => {});
  coverageCards[who] = (await card.innerText().catch(() => "")).replace(/\s+/g, " ");

  if (who === "super1") {
    const open = async (name) => { await nav(p).getByRole("button", { name, exact: true }).click(); await p.waitForTimeout(1000); };
    await open("Staff Team");
    await open("Settings");
    check("security", "Settings has no passkey section any more (owner, 9 Dec)", (await p.getByText(/passkey/i).count()) === 0);
    check("security", "Settings shows two-factor sign-in as on, with a way to turn it off", await p.getByRole("region", { name: "Two-factor sign-in" }).getByText("On", { exact: true }).isVisible().catch(() => false) && await p.getByRole("button", { name: "Turn off" }).isVisible().catch(() => false));
    await open("Staff Team");
    await p.getByText(staff.support.email).first().waitFor({ timeout: 20000 }).catch(() => {});
    check("security", "the staff directory lists every staff account", (await Promise.all(["super1", "super2", "admin", "support"].map((k) => p.getByText(staff[k].email).first().isVisible().catch(() => false)))).every(Boolean));
    // Creator flags (owner directive 2026-11-15 §3): the seeded customer flag is listed and dismissed in one step.
    // Users (owner, 22 Nov): the seeded customer account opens with its plan, credits and people.
    await open("Users");
    // The first account opens beside the list (owner design, 29 Nov).
    await p.locator("tbody tr").first().click();
    const drawer = p.getByRole("complementary", { name: "Account details" });
    await drawer.getByText("Credit history").waitFor({ timeout: 20000 }).catch(() => {});
    const drawerText = (await drawer.innerText().catch(() => "")).replace(/\s+/g, " ");
    check("users", "a Super Admin opens an account: plan, credits, credit history, people, add credits and assign plan", ["Plan", "Credits", "Credit history", "People", "Add credits", "Assign plan"].every((t) => drawerText.toUpperCase().includes(t.toUpperCase())), drawerText.slice(0, 200));
    await drawer.getByRole("button", { name: "Close account details" }).click();
    check("users", "closing the account panel gives the list the full width", !(await drawer.isVisible().catch(() => false)));
    // Overview (owner design, 29 Nov): every API in one grid with filters; opening one shows its quota, spend and accounts.
    await open("Overview");
    const apis = p.getByRole("region", { name: "Every API and key" });
    await apis.getByRole("button", { name: /^Open / }).first().waitFor({ timeout: 20000 }).catch(() => {});
    const filters = await apis.getByRole("group", { name: "Filter APIs" }).getByRole("button").count().catch(() => 0);
    await apis.getByRole("button", { name: /^Open / }).first().click().catch(() => {});
    const inspector = p.getByRole("dialog");
    await inspector.getByText("Who called it, and why").waitFor({ timeout: 15000 }).catch(() => {});
    const inspectorText = (await inspector.innerText().catch(() => "")).replace(/\s+/g, " ");
    check("overview", "Overview lists every API in one grid with All/Online/Warning/Paused, and one opens with quota, spend, today's calls, limit hits, models and who called it", filters === 4 && /Quota left/i.test(inspectorText) && /Spend/i.test(inspectorText) && /Calls today/i.test(inspectorText) && /Limit reached today/i.test(inspectorText) && /Models/i.test(inspectorText) && /Who called it, and why/i.test(inspectorText), `${filters} | ${inspectorText.slice(0, 160)}`);
    await inspector.getByRole("button", { name: "Done" }).click().catch(() => {});
    await open("Subscriptions");
    check("users", "Subscriptions shows the plan distribution from the database", await p.getByRole("region", { name: "Plan distribution" }).isVisible().catch(() => false));
    // Owner, 8 Dec: the receipt a customer sent is listed with who sent it, and its photo opens.
    const receipts = p.getByRole("region", { name: "Bank transfer receipts" });
    await receipts.getByText("Waiting").first().waitFor({ timeout: 15000 }).catch(() => {});
    const receiptRow = (await receipts.innerText().catch(() => "")).replace(/\s+/g, " ");
    await receipts.getByRole("row").nth(1).click().catch(() => {});
    const receiptDrawer = p.getByRole("dialog", { name: /./ });
    await receiptDrawer.getByRole("img", { name: "Receipt the customer sent" }).waitFor({ timeout: 15000 }).catch(() => {});
    const receiptImg = await receiptDrawer.getByRole("img", { name: "Receipt the customer sent" }).evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false);
    const receiptText = (await receiptDrawer.innerText().catch(() => "")).replace(/\s+/g, " ");
    check("users", "Subscriptions lists a customer's bank transfer receipt (who sent it, plan, amount) and opens its photo with Approve and Reject", receiptSent === 201 && /Growth/.test(receiptRow) && /@/.test(receiptRow) && receiptImg && /E2E-TRX-1/.test(receiptText) && /Approve and grant/.test(receiptText), `sent ${receiptSent}; ${receiptRow.slice(0, 160)}`);
    await receiptDrawer.getByRole("button", { name: "Close" }).click().catch(() => {});
    // Owner, 8 Dec: the Outreach log page opens for Admins and the CEO.
    await open("Outreach");
    check("users", "Outreach opens with its totals and the log", await p.getByRole("heading", { name: "Outreach" }).isVisible().catch(() => false) && await p.getByRole("region", { name: "Outreach log" }).isVisible().catch(() => false));
    // Owner, 1 Dec: "Mark all as read" really clears the console bell (it used to fail on the empty 204 reply).
    const bell = p.getByRole("button", { name: /^Notifications/ });
    await bell.click();
    const markAll = p.getByRole("button", { name: "Mark all as read" });
    const before = await bell.getAttribute("aria-label");
    const hadNew = await markAll.isEnabled().catch(() => false);
    await markAll.click().catch(() => {});
    await p.waitForFunction(() => document.querySelector('button[aria-label^="Notifications"]')?.getAttribute("aria-label") === "Notifications", null, { timeout: 15000 }).catch(() => {});
    const after = await bell.getAttribute("aria-label");
    const errorToast = await p.getByText(/Unexpected response|Couldn't/).first().isVisible().catch(() => false);
    check("bell", "Mark all as read clears the console bell's count", hadNew && after === "Notifications" && !errorToast, `before=${before} after=${after} enabled=${hadNew}`);
    await p.keyboard.press("Escape");
    // Owner, 1 Dec: the trial form a person filled in opens in full from Trials.
    await open("Trials");
    await p.getByRole("button", { name: "Open form" }).first().click().catch(() => {});
    const form = p.getByRole("dialog", { name: /./ });
    await form.getByText("Best time to call").waitFor({ timeout: 15000 }).catch(() => {});
    check("trials", "Open form shows everything the person filled in on the trial form", await form.getByText("Best time to call").isVisible().catch(() => false) && await form.getByText("Business email").isVisible().catch(() => false));
    await form.getByRole("button", { name: "Close" }).click().catch(() => {});
    // Trash and Ban (owner, 23 Nov): a Trash filter, and Move to Trash / Ban on the selected creator.
    await open("Creator Checks");
    await p.getByRole("button", { name: /^Trash/ }).first().waitFor({ timeout: 15000 }).catch(() => {});
    const trashPill = await p.getByRole("button", { name: /^Trash/ }).first().isVisible().catch(() => false);
    // The actions belong to the selected creator, whose details load after the list (wait for them, as a person would).
    await p.getByRole("button", { name: "Move to Trash" }).first().waitFor({ timeout: 15000 }).catch(() => {});
    const trashBtns = (await p.getByRole("button", { name: "Move to Trash" }).count()) > 0 && (await p.getByRole("button", { name: "Trash and Ban", exact: true }).count()) > 0;
    check("creators", "Creator Checks has a Trash filter and Move to Trash / Ban actions", trashPill && trashBtns, `pill=${trashPill} buttons=${trashBtns}`);
    const pages = p.getByRole("navigation", { name: "Creator pages" });
    // Owner, 7 Dec: fewer tabs. Opens on In search; Not approachable, No niche, Follower count, Doesn't qualify, Not a creator, Needs review, Trash.
    check("creators", "Creator Checks opens on In search, with the owner's 8 tabs", await pages.getByRole("button", { name: /^In search/, pressed: true }).isVisible().catch(() => false) && (await Promise.all(["Not approachable", "No niche", "Follower count", "Doesn't qualify", "Not a creator", "Needs review", "Trash"].map((n) => pages.getByRole("button", { name: new RegExp(`^${n}`) }).first().isVisible().catch(() => false)))).every(Boolean));
    // Smaller categories sit under Needs review as chips (owner, 7 Dec).
    await pages.getByRole("button", { name: /^Needs review/ }).first().click().catch(() => {});
    const review = p.getByRole("group", { name: "Needs review" });
    await review.waitFor({ timeout: 10000 }).catch(() => {});
    const tabNames = await review.getByRole("button").allInnerTexts().catch(() => []);
    check("creators", "Needs review holds Reported by customers and Contact reported wrong",  tabNames.some((t) => t.startsWith("Reported by customers")) && tabNames.some((t) => t.startsWith("Contact reported wrong")), tabNames.join(" | ").slice(0, 200));
    // Reported Profiles' link opens that exact creator in Creator Checks (by id).
    await open("Reported Profiles");
    await p.getByRole("listitem", { name: "Report on E2E Flagged Shop" }).getByRole("link", { name: "Open in Creator Checks" }).click().catch(() => {});
    await p.getByText("Showing the creator you opened from Reported Profiles.").waitFor({ timeout: 20000 }).catch(() => {});
    await p.getByRole("region", { name: "Creators" }).getByText("E2E Flagged Shop").first().waitFor({ timeout: 20000 }).catch(() => {});
    check("creators", "a creator opened by id from Reported Profiles is shown in Creator Checks", await p.getByRole("region", { name: "Creators" }).getByText("E2E Flagged Shop").first().isVisible().catch(() => false), `${p.url()} | ${(await p.getByRole("main").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 400)}`);
    await open("Creator Checks");
    // Contacts (owner, 29 Nov): the selected creator's contacts, and an Admin adds one with a reason.
    const contacts = p.getByRole("region", { name: "Contacts" });
    await contacts.waitFor({ timeout: 15000 }).catch(() => {});
    await contacts.getByLabel("New contact").fill("e2e-contact@studio.pk").catch(() => {});
    await contacts.getByLabel("Reason for the contact change").fill("Staff E2E: creator replied from this address").catch(() => {});
    await contacts.getByRole("button", { name: "Add contact" }).click().catch(() => {});
    await p.getByText("Contact added").first().waitFor({ timeout: 20000 }).catch(() => {});
    // On a failure, say which half failed (25 Dec): the confirmation, or the masked address in the list.
    // The list reloads after the confirmation (about 0.4 s in the 25 Dec run), so wait for the address, not one read.
    const contactToast = await p.getByText("Contact added").first().isVisible().catch(() => false);
    await contacts.getByText(/e\*\*\*@s\*\*\*\.pk/).first().waitFor({ timeout: 15000 }).catch(() => {});
    const contactText = (await contacts.innerText().catch(() => "")).replace(/\s+/g, " ");
    check("creators", "Creator Checks shows a creator's contacts and an Admin adds one with a reason", contactToast && /e\*\*\*@s\*\*\*\.pk/.test(contactText), `toast=${contactToast} | ${contactText.slice(0, 300)}`);
    await open("Reported Profiles");
    const flag = p.getByRole("listitem", { name: "Report on E2E Flagged Shop" });
    await flag.waitFor({ timeout: 20000 }).catch(() => {});
    const flagText = (await flag.innerText().catch(() => "")).replace(/\s+/g, " ");
    check("flags", "the customer's flag is listed with its reason, note and source, without the submitter", /Not an individual creator/.test(flagText) && flagText.includes("This is a shop, not a person") && /Live Discovery/.test(flagText) && !flagText.includes("brand@e2e-staff.test"), flagText.slice(0, 200));
    // Owner, 30 Nov: the reported creator can be edited right on the report.
    await flag.getByRole("button", { name: "Edit creator" }).click().catch(() => {});
    await flag.getByRole("region", { name: "Creator E2E Flagged Shop" }).waitFor({ timeout: 20000 }).catch(() => {});
    check("flags", "Edit creator opens the creator editor inside the report", await flag.getByRole("button", { name: "Save Profile Changes" }).isVisible().catch(() => false));
    await flag.getByRole("button", { name: "Close editor" }).click().catch(() => {});
    await flag.getByLabel("Note for E2E Flagged Shop").fill("Checked: a person runs this account");
    await flag.getByRole("button", { name: "Dismiss", exact: true }).click();
    await p.getByText("Report dismissed").first().waitFor({ timeout: 20000 }).catch(() => {});
    check("flags", "a Super Admin dismisses the report with a note", await p.getByText("Report dismissed").first().isVisible().catch(() => false));
    // Marketplace Policy (Stage 3): live money OFF, and every number the founder has not confirmed is marked as such.
    await open("Marketplace Policy");
    await p.getByText(/Live money is OFF/).first().waitFor({ timeout: 20000 }).catch(() => {});
    check("escrow", "Marketplace Policy shows live money OFF and REQUIRES_FOUNDER_CONFIRMATION on unconfirmed numbers",
      await p.getByText(/Live money is OFF/).first().isVisible().catch(() => false) && (await p.getByText("REQUIRES_FOUNDER_CONFIRMATION", { exact: true }).count()) >= 1);
    await open("Escrow & Deposits");
    await p.getByText(/^Balanced: /).first().waitFor({ timeout: 20000 }).catch(() => {});
    check("escrow", "Escrow & Deposits shows the ledger check balanced (every order zero-sum)", await p.getByText(/^Balanced: /).first().isVisible().catch(() => false));
    // Activity Log (owner design, 29 Nov): plain words, searchable, with the reason under each action.
    await open("Activity Log");
    // Owner, 30 Nov: the log opens on the CEO's own actions; the bootstraps were done by the harness, so show everyone.
    await p.getByLabel("Whose activity").selectOption("all");
    await p.getByLabel("Search activity").fill("CEO account created");
    const rows = p.locator("tbody tr").filter({ hasText: "CEO account created" });
    await rows.first().waitFor({ timeout: 20000 }).catch(() => {});
    const auditText = (await p.locator("tbody").innerText().catch(() => "")).replace(/\s+/g, " ");
    check("audit", "the audit log shows both Super Admin bootstraps with operator and reason", (await rows.count()) === 2 && auditText.includes("Staff E2E: first platform owner") && auditText.includes("Staff E2E: second owner for co-sign"), auditText.slice(0, 200));
    // Creator Claims (Stage 2): the screenshot is shown, no decision without a reason, one approved and one rejected.
    await open("Creator Claims");
    const decided = [];
    for (const [who, decision] of [["creatorA", "Approve"], ["creatorB", "Reject"]]) {
      const c = pendingClaims[who];
      await p.getByRole("row").filter({ hasText: `@${c.handle}` }).first().click({ timeout: 20000 }).catch(() => {});
      const d = p.getByRole("dialog", { name: `@${c.handle} · instagram` });
      if (!(await d.waitFor({ timeout: 15000 }).then(() => true, () => false))) { decided.push(`${who}: no drawer`); continue; }
      if (who === "creatorA") {
        const img = await d.getByRole("img").first().waitFor({ timeout: 15000 }).then(() => true, () => false);
        const f = await axeFindings(p);
        check("claims", "the claim drawer shows the screenshot and the claimant, with no serious or critical WCAG 2.2 A/AA issues", img && (await d.innerText()).includes(people.creatorA.email) && f.length === 0, f.join(" | "));
      }
      const button = d.getByRole("button", { name: decision, exact: true });
      const needsReason = await button.isDisabled();
      await d.getByLabel("Reason (kept in the audit log)").fill(who === "creatorA" ? "Settings screenshot shows the same handle and the claimant's email" : "Screenshot does not show this account's settings");
      await button.click();
      await d.waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
      const state = (await cApi(who, "GET", `/v1/creator/claims/${c.id}`)).json?.state;
      decided.push(`${who}:${needsReason}:${state}`);
    }
    check("claims", "a decision needs a reason; the approved claim is verified and the rejected one is rejected", decided.join(",") === "creatorA:true:verified_anchor,creatorB:true:rejected", decided.join(","));
    // Demographics (Stage 2): the approved creator reports an audience with an insights screenshot; staff verify it.
    const portalData = (await cApi("creatorA", "GET", "/v1/creator/portal")).json;
    const profileId = portalData?.demographics?.[0]?.profileId;
    await cApi("creatorA", "PUT", `/v1/creator/demographics/${profileId}`, { countries: [{ label: "Pakistan", pct: 80 }], cities: [{ label: "Lahore", pct: 45 }], ages: [], gender: [] });
    const asked = await cApi("creatorA", "POST", `/v1/creator/demographics/${profileId}/proof`, { image: `data:image/png;base64,${receiptPng}` });
    await open("Demographics");
    await p.getByRole("row").filter({ hasText: "@fxlahorebridal" }).first().click({ timeout: 20000 }).catch(() => {});
    const dd = p.getByRole("dialog", { name: "@fxlahorebridal · instagram" });
    await dd.waitFor({ timeout: 15000 }).catch(() => {});
    await dd.getByLabel("Reason (kept in the audit log)").fill("Insights screenshot matches the reported countries").catch(() => {});
    await dd.getByRole("button", { name: "Mark verified", exact: true }).click({ timeout: 10000 }).catch(() => {});
    await dd.waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    const demoStatus = (await cApi("creatorA", "GET", "/v1/creator/portal")).json?.demographics?.[0]?.status;
    check("demographics", "a creator's audience with an insights screenshot is verified by staff in the console", asked.status === 200 && demoStatus === "verified", `${asked.status} ${demoStatus}`);
    // Contact Sharing (Stage 2): a phone number in the published bio is hidden and logged; an Admin+ warns with a reason.
    const bio = await cApi("creatorA", "PUT", "/v1/creator/profile", { bio: "Bridal looks in Lahore. Call me on 0300 7654321" });
    await open("Contact Sharing");
    const reasonBox = p.getByLabel(`Reason for ${people.creatorA.email}`).first();
    await reasonBox.fill("Phone number in the public bio", { timeout: 20000 }).catch(() => {});
    await p.getByRole("button", { name: "Warn", exact: true }).first().click({ timeout: 10000 }).catch(() => {});
    await p.waitForTimeout(1500);
    contactBio = bio.status;
  }
  const offered = [];
  for (const name of [...EVERYONE, ...ADMIN_ONLY]) if (await nav(p).getByRole("button", { name, exact: true }).isVisible().catch(() => false)) offered.push(name);
  const expected = who === "support" ? EVERYONE : [...EVERYONE, ...ADMIN_ONLY];
  check("staff", `${role} is offered exactly the sections of the role`, expected.every((n) => offered.includes(n)) && offered.length === expected.length, offered.join(", "));
  for (const name of offered) {
    await nav(p).getByRole("button", { name, exact: true }).click();
    await p.waitForTimeout(1200);
    // A toast caught mid-fade is reported at partial opacity; scan the settled page.
    for (const b of await p.getByRole("button", { name: "Dismiss" }).all()) await b.click().catch(() => {});
    await p.waitForTimeout(400);
    // E2E_SHOTS=1: a full-page screenshot of every section, for design review (audit 25 Nov).
    if (process.env.E2E_SHOTS === "1") await p.screenshot({ path: join(out, `shot-${role}-${name.replace(/[^a-z0-9]+/gi, "_")}.png`), fullPage: true }).catch(() => {});
    const found = await axeFindings(p);
    check("a11y", `${role} › ${name}: no serious or critical WCAG 2.2 A/AA issues`, found.length === 0, found.join(" | "));
  }
  if (who === "support") {
    // Phone width (overnight directive §2 Persona C: 375×812): every section reachable and clean under axe.
    await p.setViewportSize({ width: 375, height: 812 });
    const unreachable = [];
    const issues = [];
    for (const name of offered) {
      await p.getByRole("button", { name: "Open menu" }).click().catch(() => {});
      const b = nav(p).getByRole("button", { name, exact: true });
      if (!(await b.isVisible().catch(() => false))) { unreachable.push(name); continue; }
      await b.click();
      await p.waitForTimeout(1000);
      for (const d of await p.getByRole("button", { name: "Dismiss" }).all()) await d.click().catch(() => {});
      await p.waitForTimeout(300);
      issues.push(...(await axeFindings(p)).map((f) => `${name}: ${f}`));
    }
    check("a11y", "Support console at 375×812: every section reachable from the menu", unreachable.length === 0, unreachable.join(", "));
    check("a11y", "Support console at 375×812: no serious or critical WCAG 2.2 A/AA issues", issues.length === 0, issues.slice(0, 5).join(" | "));
  }
  await ctx.close();
}

const supportToken = await apiToken("support");
const coverage = await (await fetch(`${API}/admin/v1/ops/eligibility`, { headers: { authorization: `Bearer ${supportToken}` } })).json();
check("eligibility", "the Overview coverage card shows the API's counts to Super Admin and Support (counts only)",
  coverage.total > 0 && ["super1", "support"].every((w) => coverageCards[w]?.includes(`${coverage.eligible} of ${coverage.total} creators in the search catalogue qualify`)) && !(coverageCards.support ?? "@").includes("@"),
  `${coverage.eligible}/${coverage.total} | ${(coverageCards.support ?? "").slice(0, 160)}`);
const blocked = await Promise.all(["/admin/v1/staff", "/admin/v1/audit", "/admin/v1/ops/provider-controls"].map(async (path) => (await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${supportToken}` } })).status));
check("roles", "Support is refused staff management, the audit log and provider controls (API 403)", blocked.every((s) => s === 403), blocked.join(","));
// Catalogue review: Support sees the queue and, since 30 Nov (owner), decides too (an unknown creator is 404, not 403).
const reviewRead = await fetch(`${API}/admin/v1/catalogue/review?kind=country`, { headers: { authorization: `Bearer ${supportToken}` } });
const reviewDecide = await fetch(`${API}/admin/v1/catalogue/creators/00000000-0000-4000-8000-000000000000/country`, { method: "POST", headers: { authorization: `Bearer ${supportToken}`, "content-type": "application/json" }, body: JSON.stringify({ country: "PK", evidence: "Staff E2E: should be refused" }) });
check("roles", "Support reads the catalogue review queue and may decide a country (API 200 / not 403)", reviewRead.status === 200 && reviewDecide.status !== 403, `${reviewRead.status}/${reviewDecide.status}`);
// Creator flags: Support reads the queue (the dismissed flag is there) and, since 30 Nov (owner), may decide one.
const flagsRead = await fetch(`${API}/admin/v1/catalogue/flags?status=dismissed`, { headers: { authorization: `Bearer ${supportToken}` } });
const dismissed = flagsRead.status === 200 ? (await flagsRead.json()).items : [];
const flagDecide = await fetch(`${API}/admin/v1/catalogue/flags/00000000-0000-4000-8000-000000000000/decision`, { method: "POST", headers: { authorization: `Bearer ${supportToken}`, "content-type": "application/json" }, body: JSON.stringify({ action: "dismiss", note: "not allowed" }) });
check("flags", "Support reads the flag queue (dismissed flag listed with the decision) and may decide (API 200 / not 403)",
  flagsRead.status === 200 && dismissed.some((f) => f.creatorId === staff.fixtures.creatorId && /a person runs this account/.test(f.resolution ?? "")) && flagDecide.status !== 403, `${flagsRead.status}/${flagDecide.status}`);
// Support ticket workflow (owner directive 2026-11-15 §5): open the customer's ticket, read the thread, reply, then
// open → in progress → resolved → closed.
const sAuth = { authorization: `Bearer ${supportToken}`, "content-type": "application/json" };
const ticketList = await (await fetch(`${API}/admin/v1/support/tickets`, { headers: sAuth })).json();
const thread = await (await fetch(`${API}/admin/v1/support/tickets/${staff.fixtures.ticketId}`, { headers: sAuth })).json();
check("support", "Support finds the customer's ticket and reads its thread", ticketList.tickets?.some((t) => t.id === staff.fixtures.ticketId) && thread.messages?.some((m) => m.authorKind === "customer" && /follower count/.test(m.body)));
const steps = [];
for (const body of [{ body: "Thanks, we are checking this creator now.", status: "in_progress" }, { status: "resolved" }, { status: "closed" }]) {
  const r = await fetch(`${API}/admin/v1/support/tickets/${staff.fixtures.ticketId}`, { method: "PATCH", headers: sAuth, body: JSON.stringify(body) });
  steps.push(`${r.status}:${r.status < 300 ? (await r.json()).status : ""}`);
}
const after = await (await fetch(`${API}/admin/v1/support/tickets/${staff.fixtures.ticketId}`, { headers: sAuth })).json();
check("support", "Support replies and moves the ticket open → in progress → resolved → closed", steps.join(",") === "200:in_progress,200:resolved,200:closed" && after.status === "closed" && after.messages?.some((m) => m.authorKind === "staff" && /checking this creator/.test(m.body)), steps.join(","));
const adminToken = await apiToken("admin");
const keyless = await fetch(`${API}/admin/v1/staff`, { headers: { authorization: `Bearer ${adminToken}` } });
const keylessWrite = await fetch(`${API}/admin/v1/ops/jobs/00000000-0000-4000-8000-000000000000/retry`, { method: "POST", headers: { authorization: `Bearer ${adminToken}`, "content-type": "application/json" }, body: "{}" });
check("security", "a signed-in Admin reads admin pages and reaches changes with no passkey (owner, 9 Dec): a change without a reason is 400, not 403", keyless.status === 200 && keylessWrite.status === 400, `${keyless.status}/${keylessWrite.status}`);
// Contact Sharing and role limits (Stage 2), through the staff API.
const pendingLeaks = await (await fetch(`${API}/admin/v1/conduct/leakage`, { headers: { authorization: `Bearer ${adminToken}` } })).json().catch(() => ({}));
const [leakId, leakStatus, rawShown, warnings] = sql(`select e.id || '|' || e.status || '|' || (e.masked_excerpt like '%7654321%') || '|' || (select count(*) from platform.conduct_warnings w where w.user_id = e.user_id) from platform.leakage_events e where e.context = 'creator_bio' and e.masked_excerpt like 'Bridal looks in Lahore.%'`).split("|");
check("conduct", "the phone number in a published bio was hidden and logged; an Admin+ warned once with a reason in the console, and it left the queue",
  contactBio === 200 && leakStatus === "warning_issued" && rawShown === "false" && warnings === "1" && !(pendingLeaks.events ?? []).some((e) => e.id === leakId), `${contactBio} ${leakStatus} raw=${rawShown} warnings=${warnings}`);
const supportWarn = await fetch(`${API}/admin/v1/conduct/leakage/${leakId}/decision`, { method: "POST", headers: { authorization: `Bearer ${supportToken}`, "content-type": "application/json" }, body: JSON.stringify({ decision: "dismiss", reason: "Support should not decide this" }) });
const supportClaims = await fetch(`${API}/admin/v1/creator-claims?filter=rejected`, { headers: { authorization: `Bearer ${supportToken}` } });
const customerClaims = await fetch(`${API}/admin/v1/creator-claims?filter=pending_review`, { headers: { authorization: `Bearer ${people.creatorA.token}` } });
check("roles", "Support reads the claims queue but may not decide contact sharing (403); a customer token gets no staff queue (401)", supportClaims.status === 200 && supportWarn.status === 403 && customerClaims.status === 401, `${supportClaims.status}/${supportWarn.status}/${customerClaims.status}`);
// Stage 4 (CP-7): every staff route against every role, generated from the code (role-matrix.mjs).
await roleMatrix({ API, out, label, check, tokens: { super_admin: await apiToken("super1"), admin: adminToken, support: supportToken, brand: trialToken, creator: people.creatorA.token } });
check("health", "no 5xx responses", serverErrors.length === 0, serverErrors.join(" | "));
check("health", "no uncaught page errors", pageErrors.length === 0, pageErrors.join(" | "));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
writeFileSync(join(out, `results-${label}.json`), JSON.stringify({ label, at: new Date().toISOString(), passed: results.length - failed, failed, results }));
console.log(JSON.stringify({ label, passed: results.length - failed, failed }));
process.exit(failed ? 1 : 0);
