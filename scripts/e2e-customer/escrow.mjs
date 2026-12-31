/* global process, console, URL, fetch, Buffer, document, localStorage, window, getComputedStyle -- Node script; document/storage run inside the browser page */
// Escrow marketplace E2E (Stage 3, CP-5) through the real local UI → API → PostgreSQL (mushin_e2e), after the creator phase.
// Live money is off until the founder confirms: an offer is refused first. Then, in this disposable database only, the
// policy is confirmed and live money switched on as the database owner (never a route). A brand sends a funded offer
// from the creator's profile, the creator accepts, the brand sends a deposit receipt, the CEO verifies it with two-factor
// (Admin and Support are refused), the creator sees "Funds secured", starts, delivers, the brand approves and reviews;
// contact details are hidden; the creator's payout method needs a fresh sign-in and starts the 72-hour wait; nothing is
// paid out. Every ledger stays zero-sum. Usage: node escrow.mjs <run-label>. Nothing leaves this machine.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

const [label = "run"] = process.argv.slice(2);
const phase = "escrow";
const APP = "http://localhost:5173";
const REPO = join(dirname(fileURLToPath(import.meta.url)), "../..");
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const out = process.env.E2E_OUT ?? join(tmpdir(), "mushin-e2e");
const here = pathToFileURL(join(out, "/"));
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
/** Staff accounts in this database, with fresh two-factor tokens (they last 15 minutes, so this runs again later). */
const staffTokens = () => {
  execFileSync(process.execPath, ["--env-file-if-exists=.env", "--import", "tsx", "scripts/e2e-customer/escrow-seed.ts"], { cwd: REPO, env: process.env, stdio: "ignore" });
  return JSON.parse(readFileSync(join(out, "escrow-staff.json"), "utf8"));
};
const call = async (bearer, method, path, body, key) => {
  const headers = { authorization: `Bearer ${bearer}`, ...(body ? { "content-type": "application/json" } : {}), ...(method !== "GET" ? { "idempotency-key": key ?? randomUUID() } : {}) };
  const r = await fetch(`http://localhost:4000${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, type: r.headers.get("content-type"), json: await r.json().catch(() => null) };
};
const api = (who, method, path, body, key) => call(ids[who].token, method, path, body, key);
const session = (who) => ({ access_token: ids[who].token, token_type: "bearer", expires_in: ids[who].exp - Math.floor(Date.now() / 1000), expires_at: ids[who].exp, refresh_token: "e2e-local",
  user: { id: ids[who].sub, aud: "authenticated", role: "authenticated", email: ids[who].email, user_metadata: { full_name: ids[who].name }, app_metadata: {}, email_confirmed_at: new Date().toISOString(), created_at: new Date().toISOString() } });
async function axeFindings(p) {
  await p.waitForTimeout(900);
  if (!(await p.evaluate(() => typeof globalThis.axe !== "undefined"))) await p.addScriptTag({ content: AXE });
  return p.evaluate(async () => {
    const r = await globalThis.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"] } });
    return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.html.replace(/\s+/g, " ").slice(0, 120)).join(" ; ")}`);
  });
}
const widthOffenders = (p) => p.evaluate(() => {
  const w = window.innerWidth;
  const found = document.documentElement.scrollWidth > w + 1 ? [`document ${document.documentElement.scrollWidth}px`] : [];
  const inScroller = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== "visible") return true; return false; };
  for (const e of document.querySelectorAll("body *")) {
    const b = e.getBoundingClientRect();
    if (b.width && b.height && b.right > w + 1 && getComputedStyle(e).visibility !== "hidden" && !inScroller(e)) found.push(`${e.tagName.toLowerCase()} "${(e.textContent || "").trim().slice(0, 30)}"`);
    if (found.length >= 4) break;
  }
  return found;
});
const shot = (p, n) => p.screenshot({ path: decodeURIComponent(new URL(`${n}.png`, shots).pathname).replace(/^\/([A-Z]:)/, "$1"), fullPage: true }).catch(() => {});
const ledgerZero = (orderId) => sql(`select coalesce(sum(delta_minor), 0) from escrow.ledger_entries where order_id = '${orderId}'`) === "0";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: false, args: ["--headless=new"] });
const consoleErrors = [];
const serverErrors = [];
async function pageAs(who, viewport = { width: 1440, height: 950 }) {
  const ctx = await browser.newContext({ viewport, ...(viewport.width < 600 ? { isMobile: true, hasTouch: true } : {}) });
  // Only on the first load: a later "sign in again" in the page (signInCreator) must survive reloads.
  await ctx.addInitScript(([k, v, a, b]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); localStorage.setItem(a, "1"); localStorage.setItem(b, "1"); }, [`sb-${ref}-auth-token`, JSON.stringify(session(who)), `mushin.welcomeDismissed.${ids[who].sub}`, `mushin.onboarded.${ids[who].sub}`]);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => consoleErrors.push(`${who}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|status of 4\d\d|AuthApiError|Invalid Refresh Token/.test(m.text())) consoleErrors.push(`${who}: ${m.text()}`); });
  p.on("response", (r) => { if (r.status() >= 500 && r.url().includes(":4000")) serverErrors.push(`${r.status()} ${r.url()}`); });
  return p;
}
const visible = (locator, timeout = 15000) => locator.first().waitFor({ timeout }).then(() => true, () => false);
/** Runs one part of the journey; a failure is a FAIL with a screenshot, and the rest still runs. */
async function part(area, name, p, fn) {
  try { await fn(); } catch (err) { await shot(p, `escrow-${area}-FAILED`); check(area, name, false, err instanceof Error ? err.message.split("\n")[0] : String(err)); }
}
async function openOrder(p, path, title) {
  await p.goto(`${APP}/${path}`);
  await p.getByRole("button", { name: new RegExp(title) }).first().click({ timeout: 20000 });
  await p.getByRole("heading", { level: 2, name: title }).waitFor({ timeout: 15000 });
}

const creatorId = sql("select creator_id from gcp.creator_profiles where handle = 'fxchaicorner' and platform = 'instagram'");
const TITLE = `E2E launch reel ${label.slice(-6)}`;

// ── 1. Live money off: nothing can be ordered, and the browser says so ──
const off = await api("owner", "POST", "/v1/deals", { creatorId, title: "Before the founder", brief: "This must be refused while live money is off.", usageRights: "", revisionsAllowed: 1, acceptTerms: true, milestones: [{ title: "Reel", amountMinor: 1_000_000, dueDate: null }] });
check("policy", "with live money off an offer is refused (live_money_off)", off.status >= 400 && off.json?.error?.details?.reason === "live_money_off", `${off.status} ${JSON.stringify(off.json?.error ?? {}).slice(0, 120)}`);
let staff = staffTokens();
check("setup", "CEO, Admin and Support staff accounts exist in mushin_e2e", Boolean(staff.ceo?.id && staff.admin?.id && staff.support?.id));
// Test-only, disposable database: the founder confirms a 10% commission, then live money is switched on as the owner.
sql("update escrow.policy_settings set creator_commission_bps = 1000, tax_withholding_bps = 0");
sql(`update escrow.policy_settings set founder_confirmed_at = now(), founder_confirmed_by_staff_id = '${staff.ceo.id}'`);
sql("update escrow.policy_settings set live_money_enabled = true");
const pol = await api("owner", "GET", "/v1/deals/policy");
check("policy", "the brand reads live money on and a 10% commission after the founder confirmed", pol.json?.liveMoney === true && pol.json?.commissionBps === 1000, JSON.stringify(pol.json).slice(0, 160));

// ── 2. Brand: a funded offer from the creator's profile ──
const b = await pageAs("owner");
let orderId = "";
await part("brand", "the brand sends a funded offer from the profile panel", b, async () => {
  await b.goto(`${APP}/dashboard`);
  await b.getByRole("heading", { name: /Welcome back/ }).waitFor({ timeout: 30000 });
  await b.getByRole("button", { name: "Search", exact: true }).first().click();
  const input = b.getByPlaceholder(/Find Pakistani creators/);
  await b.waitForFunction(() => { const x = [...document.querySelectorAll("button")].find((y) => /Search Existing Creators/.test(y.textContent ?? "")); return !!x && !x.disabled; }, null, { timeout: 15000 });
  await input.fill("food");
  await input.press("Enter");
  await b.getByText("@fxchaicorner").first().click({ timeout: 30000 });
  // Spec D.5: Approach offers the funded order too. The checkout opens over Approach; one Escape closes only it.
  const prof = b.getByRole("dialog", { name: "Creator profile" });
  await prof.getByRole("button", { name: "Approach", exact: true }).first().click({ timeout: 15000 });
  const picker = b.getByRole("dialog", { name: /^Approach / });
  await picker.getByRole("button", { name: "Start a funded order" }).click({ timeout: 15000 });
  const nested = b.getByRole("dialog", { name: /^Funded order with/ });
  await nested.waitFor({ timeout: 10000 });
  await b.keyboard.press("Escape");
  const nestedClosed = await nested.waitFor({ state: "detached", timeout: 5000 }).then(() => true, () => false);
  const pickerOpen = await picker.isVisible();
  await b.keyboard.press("Escape");
  const pickerClosed = await picker.waitFor({ state: "detached", timeout: 5000 }).then(() => true, () => false);
  check("brand", "Approach also offers the funded order; one Escape closes only the checkout, the next only Approach", nestedClosed && pickerOpen && pickerClosed && (await prof.isVisible()), `checkout closed ${nestedClosed}, Approach open ${pickerOpen}, Approach closed ${pickerClosed}`);
  const own = prof.getByRole("region", { name: "Creator profile details" });
  await own.getByRole("button", { name: "Start a funded order" }).click({ timeout: 15000 });
  const d = b.getByRole("dialog", { name: /^Funded order with/ });
  await d.getByLabel(/^Order title/).fill(TITLE);
  await d.getByLabel(/^Brief/).fill("One reel and three stories about our Ramadan menu, posted on your Instagram.");
  await d.getByLabel("Milestone 1 title").fill("1 reel + 3 stories");
  await d.getByLabel("Milestone 1 amount in rupees").fill("25,000");
  const sums = await d.locator("dl").innerText();
  check("brand", "checkout shows the full total, the 10% commission and what the creator receives", sums.includes("Rs 25,000") && sums.includes("Rs 2,500") && sums.includes("Rs 22,500"), sums.replace(/\s+/g, " "));
  await d.getByRole("checkbox").check();
  const fa = await axeFindings(b);
  check("a11y", "checkout dialog: no serious or critical WCAG 2.2 A/AA issues", fa.length === 0, fa.join(" | "));
  await d.getByRole("button", { name: "Send funded offer" }).click();
  check("brand", "the brand is told the order was sent", await visible(b.getByText(/Order sent\./)));
  await b.getByRole("button", { name: "Open Orders" }).click();
  await b.getByRole("heading", { level: 1, name: "Orders" }).waitFor({ timeout: 15000 });
  orderId = sql(`select id from escrow.orders where contract_snapshot->>'title' = '${TITLE}'`);
  check("brand", "Orders lists the new offer as “Offer sent”", Boolean(orderId) && await visible(b.getByRole("button", { name: new RegExp(`${TITLE}.*Offer sent`) })), orderId);
});

// ── 3. Creator accepts in the portal Workroom ──
const c = await pageAs("creator");
await part("creator", "the creator accepts the offer", c, async () => {
  await openOrder(c, "creator/orders", TITLE);
  check("creator", "the creator sees what they receive (Rs 22,500), not the brand's total", await visible(c.getByText("Rs 22,500")));
  await c.getByRole("button", { name: "Accept offer" }).click();
  check("creator", "accepted: the order waits for the brand's deposit", await visible(c.getByText("Waiting for deposit")));
  const fa = await axeFindings(c);
  check("a11y", "creator Workroom: no serious or critical WCAG 2.2 A/AA issues", fa.length === 0, fa.join(" | "));
});

// ── 4. Brand sends the deposit receipt; a receipt that is not an image is refused ──
await part("brand", "the brand sends a deposit receipt", b, async () => {
  const fake = await api("owner", "POST", `/v1/deals/${orderId}/deposit`, { transferReference: "IBFT-E2E-FAKE", imageBase64: Buffer.from("<html>not a receipt</html>").toString("base64") });
  check("security", "a receipt that is not an image is refused (not_an_image)", fake.status === 400 && fake.json?.error?.details?.reason === "not_an_image", fake.status);
  await openOrder(b, "dashboard/orders", TITLE);
  await b.getByRole("button", { name: "Send deposit receipt" }).click();
  const reference = await b.locator("dl").filter({ hasText: "Reference to write" }).innerText();
  check("brand", "the deposit panel shows MUSHIN's account, the amount and the order's reference", /MUSHIN-[0-9A-F]{10}/.test(reference) && reference.includes("Rs 25,000"), /MUSHIN-[0-9A-F]{10}/.exec(reference)?.[0] ?? "no reference");
  check("brand", "the panel warns never to pay to bank details sent by email", await visible(b.getByText(/never pay to bank details sent by email/i)));
  // One reference per run: a reference already sent for a payment is refused (spec edge case 7), even in a reused database.
  await b.getByLabel(/^Transfer reference/).fill(`IBFT-E2E-${label.replace(/\D/g, "").slice(-10)}`);
  await b.getByLabel(/^Receipt photo/).setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: PNG });
  await b.getByRole("button", { name: "Send receipt" }).click();
  await b.waitForTimeout(1500);
  check("brand", "the receipt is waiting for MUSHIN staff to match it", sql(`select status from escrow.deposit_submissions where order_id = '${orderId}'`) === "submitted");
});

// ── 5. Staff: Support and Admin cannot verify money; the CEO with two-factor can ──
{
  const sid = sql(`select id from escrow.deposit_submissions where order_id = '${orderId}'`);
  const support = await call(staff.support.token, "GET", "/admin/v1/escrow/deposits?status=submitted");
  check("staff", "Support cannot open the escrow deposits queue (403)", support.status === 403, support.status);
  const list = await call(staff.admin.token, "GET", "/admin/v1/escrow/deposits?status=submitted");
  check("staff", "Admin reads the queue with the brand and creator names", list.status === 200 && list.json?.deposits?.some((x) => x.id === sid && x.order.brand && x.order.creator), list.status);
  const receipt = await fetch(`http://localhost:4000/admin/v1/escrow/deposits/${sid}/receipt`, { headers: { authorization: `Bearer ${staff.admin.token}` } });
  check("staff", "the receipt opens as an image, never cached", receipt.headers.get("content-type") === "image/png" && /no-store/.test(receipt.headers.get("cache-control") ?? ""), `${receipt.status} ${receipt.headers.get("content-type")}`);
  const byAdmin = await call(staff.admin.token, "POST", `/admin/v1/escrow/deposits/${sid}/decision`, { decision: "verify", reason: "E2E: matched on the statement" });
  check("staff", "Admin cannot verify a deposit (403)", byAdmin.status === 403, byAdmin.status);
  const byCeo = await call(staff.ceo.token, "POST", `/admin/v1/escrow/deposits/${sid}/decision`, { decision: "verify", reason: "E2E: matched on the statement" });
  check("staff", "the CEO verifies it; the order is funded and the ledger is zero-sum", byCeo.status === 200 && sql(`select status from escrow.orders where id = '${orderId}'`) === "funded" && ledgerZero(orderId), `${byCeo.status} ${sql(`select status from escrow.orders where id = '${orderId}'`)}`);
  check("staff", "the decision is in the staff audit log", sql(`select count(*) from staff.audit_log where action = 'escrow.deposit.verified' and target_id = '${orderId}' and metadata->>'depositId' = '${sid}'`) === "1");
}

// ── 6. Creator on a phone: funds secured, start, deliver, a contact detail in a message is hidden ──
const cm = await pageAs("creator", { width: 375, height: 812 });
await part("creator", "the creator works the order on a phone", cm, async () => {
  await openOrder(cm, "creator/orders", TITLE);
  check("creator", "the creator sees “Funds secured with MUSHIN — safe to produce”", await visible(cm.getByText("Funds secured with MUSHIN — safe to produce.")));
  const wide = await widthOffenders(cm);
  check("layout", "Workroom at 375px: nothing runs off the screen", wide.length === 0, wide.join(", "));
  await cm.getByRole("button", { name: "Start work" }).click();
  await cm.getByRole("button", { name: "Deliver work" }).click();
  const d = cm.getByRole("dialog", { name: "Deliver work" });
  await d.getByLabel(/^What you delivered/).fill("Reel and stories are live, link below.");
  await d.getByLabel(/^Links/).fill("https://www.instagram.com/p/E2Eescrow/");
  await d.getByRole("button", { name: "Deliver work" }).click();
  check("creator", "delivered: the 72-hour approval timer is running", await visible(cm.getByText("Delivered")) && sql(`select auto_complete_at is not null from escrow.orders where id = '${orderId}'`) === "t");
  await cm.getByRole("tab", { name: "Messages" }).click();
  await cm.getByLabel("Message", { exact: true }).fill("Happy with it? WhatsApp me at wa.me/923001234567");
  await cm.getByRole("button", { name: "Send", exact: true }).click();
  const shown = await visible(cm.getByText(/\[(messaging link|phone) hidden\]/));
  const timeline = await cm.getByRole("tabpanel").innerText();
  check("security", "a WhatsApp link in a workroom message is hidden and logged for staff", shown && !timeline.includes("923001234567") && Number(sql(`select count(*) from platform.leakage_events where context = 'order_message' and context_id = '${orderId}'`)) >= 1);
  const fa = await axeFindings(cm);
  check("a11y", "creator Workroom at 375px: no serious or critical WCAG 2.2 A/AA issues", fa.length === 0, fa.join(" | "));
  await shot(cm, "escrow-creator-375");
});

// ── 7. Brand approves (a member cannot) and reviews; the review hides a phone number ──
await part("brand", "the brand approves and reviews", b, async () => {
  const member = await api("member", "POST", `/v1/deals/${orderId}/approve`, {});
  check("security", "a workspace member cannot release money (403 role)", member.status === 403 && member.json?.error?.details?.reason === "role", member.status);
  const stranger = await api("outsider", "GET", `/v1/deals/${orderId}`);
  check("security", "someone outside the order cannot see it (404)", stranger.status === 404, stranger.status);
  await openOrder(b, "dashboard/orders", TITLE);
  await b.getByRole("button", { name: "Approve and release payment" }).click();
  await b.getByRole("dialog", { name: "Approve and release payment" }).getByRole("button", { name: "Approve and release payment" }).click();
  check("brand", "approved: the payment is clearing and the ledger is zero-sum", await visible(b.getByText("Completed, payment clearing")) && ledgerZero(orderId));
  await b.getByRole("button", { name: "Leave a review" }).click();
  const d = b.getByRole("dialog", { name: "Leave a review" });
  await d.getByRole("radio", { name: "5 stars" }).click();
  await d.getByLabel(/^Comment/).fill("Great work. Call me on 0300 1234567 for the next one.");
  await d.getByRole("button", { name: "Send review" }).click();
  check("brand", "the review is saved with the phone number hidden", await visible(b.getByText(/\[phone hidden\]/)) && !sql(`select comment from escrow.order_reviews where order_id = '${orderId}'`).includes("1234567"));
  const inv = sql(`select string_agg(kind, ',' order by kind) from escrow.order_invoices where order_id = '${orderId}'`);
  check("brand", "MUSHIN issued the deposit receipt, the commission invoice and the creator's statement", inv === "commission_invoice,creator_statement,deposit_receipt", inv);
  // Spec D.5: invoices are printable (the browser's Print or "Save as PDF"). print() is stubbed so nothing blocks the run.
  await b.getByRole("tab", { name: "Money" }).click();
  const ci = b.locator("details").filter({ hasText: "Commission invoice" }).first();
  await ci.locator("summary").click();
  await b.evaluate(() => {
    const open = window.open.bind(window);
    window.open = (...a) => { const w = open(...a); if (w) w.print = () => {}; return w; };
  });
  const [pop] = await Promise.all([b.context().waitForEvent("page", { timeout: 10000 }), ci.getByRole("button", { name: "Print or save as PDF" }).click()]);
  const printed = (await pop.evaluate(() => document.body.innerText)).replace(/\s+/g, " ");
  check("brand", "the commission invoice opens as a printable page with the order, its number and the total", printed.includes("MUSHIN — Commission invoice") && printed.includes(TITLE) && /Total Rs [\d,]+/.test(printed), printed.slice(0, 160));
  await pop.close();
  const fa = await axeFindings(b);
  check("a11y", "brand Workroom: no serious or critical WCAG 2.2 A/AA issues", fa.length === 0, fa.join(" | "));
});

// ── 8. Creator payouts on a phone: a sign-in older than 15 minutes is refused, a fresh one starts the 72-hour wait ──
/** Signs the creator in again in this page, with a sign-in made `age` seconds ago (local auth stub only). */
async function signInCreator(p, age) {
  const t = await (await fetch(`http://127.0.0.1:4999/e2e/fresh/creator?age=${age}`, { method: "POST" })).json();
  ids.creator = { ...ids.creator, token: t.token, exp: t.exp };
  await p.evaluate(([k, v]) => localStorage.setItem(k, v), [`sb-${ref}-auth-token`, JSON.stringify(session("creator"))]);
  await p.reload();
  await p.getByRole("heading", { level: 1, name: "Payouts" }).waitFor({ timeout: 15000 });
}
const fillMethod = async (p) => {
  await p.getByLabel(/^Account title/).fill("Fixture Chai Corner");
  await p.getByLabel(/^IBAN/).fill("PK36 SCBL 0000 0011 2345 6702");
  await p.getByRole("button", { name: "Save payout method" }).click();
};
await part("payouts", "the creator adds a payout method", cm, async () => {
  await cm.goto(`${APP}/creator/payouts`);
  await cm.getByRole("heading", { level: 1, name: "Payouts" }).waitFor({ timeout: 15000 });
  await signInCreator(cm, 20 * 60);
  await fillMethod(cm);
  check("payouts", "a sign-in older than 15 minutes is asked to sign in again (nothing saved)", await visible(cm.getByRole("button", { name: "Sign in again" })) && sql(`select count(*) from escrow.payout_methods m join creator.accounts a on a.id = m.creator_account_id where a.user_id = '${ids.creator.sub}'`) === "0");
  await signInCreator(cm, 0);
  await fillMethod(cm);
  check("payouts", "after signing in again the method shows only its last 4 and the 72-hour security wait", await visible(cm.getByText(/••••6702/)) && await visible(cm.getByText(/Security wait/)));
  const s = await api("creator", "GET", "/v1/payouts");
  check("security", "the payout summary never contains the full account number", s.status === 200 && s.json?.method?.coolingDown === true && !JSON.stringify(s.json).includes("SCBL00000011"), s.status);
  check("payouts", "the change is logged for the creator's security alert (logged only, no email)", sql(`select count(*) || '|' || bool_and(delivery = 'logged_only') from escrow.payout_method_events e join creator.accounts a on a.id = e.creator_account_id where a.user_id = '${ids.creator.sub}'`).startsWith("1|t"));
  const wide = await widthOffenders(cm);
  check("layout", "Payouts at 375px: nothing runs off the screen", wide.length === 0, wide.join(", "));
  const fa = await axeFindings(cm);
  check("a11y", "Payouts at 375px: no serious or critical WCAG 2.2 A/AA issues", fa.length === 0, fa.join(" | "));
  await shot(cm, "escrow-payouts-375");
});

// ── 9. No money moves: a payout is refused while clearing and in the cooldown; the timers preview changes nothing ──
{
  staff = staffTokens();
  const pay = await call(staff.ceo.token, "POST", `/admin/v1/escrow/payouts/${orderId}/confirm`, { transferReference: "RAAST-E2E", reason: "E2E: must be refused" });
  check("money", "a payout is refused while the order is clearing", pay.status === 409, `${pay.status} ${JSON.stringify(pay.json?.error ?? {}).slice(0, 100)}`);
  const before = sql(`select status from escrow.orders where id = '${orderId}'`);
  const dry = await call(staff.admin.token, "POST", "/admin/v1/escrow/timers/run", { dryRun: true });
  check("money", "a timers preview reports and changes nothing", dry.status === 200 && dry.json?.dryRun === true && sql(`select status from escrow.orders where id = '${orderId}'`) === before, dry.status);
  check("money", "zero real transfers: no payout and no refund recorded", sql("select count(*) from escrow.payouts") === "0" && sql("select count(*) from escrow.ledger_entries where account in ('payout_disbursed', 'brand_refund')") === "0");
  const rec = await call(staff.admin.token, "GET", "/admin/v1/escrow/ledger/reconcile");
  check("money", "the whole escrow ledger reconciles: every order zero-sum, no negative hold", rec.status === 200 && rec.json?.unbalanced?.length === 0 && rec.json?.negativeHolds?.length === 0, JSON.stringify(rec.json ?? {}).slice(0, 160));
  const replayKey = `escrow-replay-${label}`;
  const body = { creatorId, title: `${TITLE} retry`, brief: "A retried offer must create one order only.", usageRights: "", revisionsAllowed: 0, acceptTerms: true, milestones: [{ title: "Story", amountMinor: 500_000, dueDate: null }] };
  const r1 = await api("owner", "POST", "/v1/deals", body, replayKey);
  const r2 = await api("owner", "POST", "/v1/deals", body, replayKey);
  check("security", "a retried offer with the same Idempotency-Key creates one order", r1.status === 201 && r2.status === 201 && r1.json?.order?.id === r2.json?.order?.id && sql(`select count(*) from escrow.orders where contract_snapshot->>'title' = '${TITLE} retry'`) === "1");
}

// ── 10. Double-blind reviews (0165, 7ca0003): sealed, window lock, mutual reveal, one reply, report, brand profile ──
// The exact order: "<title> retry" (section 9) would match a plain title search too.
async function openExact(p, path) {
  await p.goto(`${APP}/${path}`);
  await p.locator("li button", { has: p.getByText(TITLE, { exact: true }) }).first().click({ timeout: 20000 });
  await p.getByRole("heading", { level: 2, name: TITLE, exact: true }).waitFor({ timeout: 15000 });
}
let at = "";
await part("reviews", "double-blind reviews, reply, report and the brand profile", c, async () => { try {
  at = "step 1: await c.goto(`${APP}/creator/orders`);";
  await c.goto(`${APP}/creator/orders`);
  const row = c.locator("li button", { has: c.getByText(TITLE, { exact: true }) }).first();
  at = "step 2: await row.waitFor({ timeout: 20000 });";
  await row.waitFor({ timeout: 20000 });
  check("reviews", "Deals list: a brand with no revealed reviews shows the neutral “New” badge, never 0.0", await visible(row.getByText("New", { exact: true })) && !(await row.textContent()).includes("0.0"));
  at = "step 3: await openExact(c, 'creator/orders');";
  await openExact(c, "creator/orders");
  const sealed = await api("creator", "GET", `/v1/creator/deals/${orderId}/reviews`);
  check("reviews", "the brand's review is sealed for the creator: state only, no rating or text", sealed.status === 200 && JSON.stringify(sealed.json).includes("pending_reveal") && !JSON.stringify(sealed.json).includes("Great work"), JSON.stringify(sealed.json).slice(0, 160));
  check("reviews", "the sealed review's text is not on the creator's page", !(await c.getByText(/Great work/).count()) && await visible(c.getByRole("button", { name: "Leave a review" })));
  // Day 14 passed (moved in this disposable database only): the creator can read the brand's review, so cannot add one.
  const saved = sql(`select reveal_at from escrow.order_reviews where order_id = '${orderId}'`);
  sql(`alter table escrow.order_reviews disable trigger reviews_guard; update escrow.order_reviews set reveal_at = now() - interval '1 hour' where order_id = '${orderId}'; alter table escrow.order_reviews enable trigger reviews_guard`);
  at = "step 4: reopen the deal";
  await openExact(c, "creator/orders"); // a reload shows the list; reopen the deal
  const late = await api("creator", "POST", `/v1/creator/deals/${orderId}/review`, { rating: 1, comment: "Too late" });
  check("reviews", "after day 14 the creator's review is refused (409 review_window_closed) and the button is gone", late.status === 409 && late.json?.error?.details?.reason === "review_window_closed" && !(await c.getByRole("button", { name: "Leave a review" }).count()), late.status);
  sql(`alter table escrow.order_reviews disable trigger reviews_guard; update escrow.order_reviews set reveal_at = '${saved}', revealed_at = null where order_id = '${orderId}'; alter table escrow.order_reviews enable trigger reviews_guard`);
  at = "step 6: reopen the deal";
  await openExact(c, "creator/orders"); // a reload shows the list; reopen the deal
  // The creator reviews with the keyboard (arrow keys move the star radio group); the second review opens both.
  at = "step 7: await c.getByRole('button', { name: 'Leave a review' }).clic";
  await c.getByRole("button", { name: "Leave a review" }).click({ timeout: 15000 });
  const d = c.getByRole("dialog", { name: "Leave a review" });
  at = "step 8: await d.getByRole('radio', { name: '1 star' }).focus();";
  await d.getByRole("radio", { name: "1 star" }).focus();
  for (let i = 0; i < 3; i += 1) await c.keyboard.press("ArrowRight");
  check("reviews", "the star picker is a keyboard radio group (4 stars chosen with arrow keys)", (await d.getByRole("radio", { name: "4 stars" }).getAttribute("aria-checked")) === "true");
  at = "step 9: await d.getByLabel(/^Comment/).fill('Clear brief and quick a";
  await d.getByLabel(/^Comment/).fill("Clear brief and quick approval.");
  at = "step 10: await d.getByRole('button', { name: 'Send review' }).click()";
  await d.getByRole("button", { name: "Send review" }).click();
  check("reviews", "both reviews are revealed at once: the creator now reads the brand's (phone hidden)", await visible(c.getByText(/\[phone hidden\]/)) && sql(`select count(*) from escrow.order_reviews where order_id = '${orderId}' and revealed_at is not null`) === "2");
  // The brand replies once, in public; a second reply is refused.
  at = "step 11: await openExact(b, 'dashboard/orders');";
  await openExact(b, "dashboard/orders");
  check("reviews", "the brand reads the creator's review", await visible(b.getByText("Clear brief and quick approval.")));
  at = "step 12: await b.getByRole('button', { name: /Reply once/ }).click();";
  await b.getByRole("button", { name: /Reply once/ }).click();
  const rd = b.getByRole("dialog", { name: "Reply to this review" });
  at = "step 13: await rd.getByLabel(/^Your reply/).fill('Thank you, happy to";
  await rd.getByLabel(/^Your reply/).fill("Thank you, happy to work again.");
  at = "step 14: await rd.getByRole('button', { name: 'Post reply' }).click()";
  await rd.getByRole("button", { name: "Post reply" }).click();
  await rd.waitFor({ state: "hidden", timeout: 15000 }); // the reply is saved before the API tries a second one
  const again = await api("owner", "POST", `/v1/deals/${orderId}/review-reply`, { reply: "Second reply" });
  check("reviews", "the brand's reply shows once; a second reply is refused (409)", await visible(b.getByText("Thank you, happy to work again.")) && again.status === 409, again.status);
  // The brand's review had a phone number: masked and already flagged, so the creator sees it under check and no Report.
  at = "step 15: reopen the deal";
  await openExact(c, "creator/orders"); // a reload shows the list; reopen the deal
  check("reviews", "a masked review is already under check: the creator sees it marked and cannot report it again", await visible(c.getByText(/Reported, being checked by MUSHIN/)) && (await c.getByRole("button", { name: /^Report/ }).count()) === 0);
  // The brand reports the creator's review with a reason; it is flagged for staff, not removed.
  at = "step 16: the brand opens Report";
  await b.getByRole("button", { name: /^Report/ }).first().click({ timeout: 15000 });
  const fd = b.getByRole("dialog", { name: "Report this review" });
  await fd.getByRole("radio").first().check();
  at = "step 17: await fd.getByRole('button', { name: 'Send report' }).click(";
  await fd.getByRole("button", { name: "Send report" }).click();
  check("reviews", "a report is recorded for staff and the review stays shown", await visible(b.getByText(/Report sent/)) && Number(sql(`select count(*) from escrow.review_flags f join escrow.order_reviews r on r.id = f.review_id where r.order_id = '${orderId}'`)) >= 1);
  // The brand's public profile from the deal, at 1440 and 375: the creator's review shows; nothing private does.
  for (const [pg, w] of [[c, 1440], [cm, 375]]) {
    at = "step 18: await openExact(pg, 'creator/orders');";
    await openExact(pg, "creator/orders");
    at = "step 19: await pg.locator('p', { hasText: /^Brand:/ }).getByRole('but";
    await pg.locator("p", { hasText: /^Brand:/ }).getByRole("button").first().click();
    const opened = await visible(pg.locator("#brand-name"));
    const text = opened ? await pg.locator("main").innerText() : "";
    check("reviews", `Brand profile at ${w}px: rating 4.0 ★ (1) and the creator's review, no emails or bank details`, opened && /4\.0/.test(text) && text.includes("Clear brief") && !/@|IBAN|PK\d{2}[A-Z]{4}/.test(text), text.slice(0, 120));
    const f = await axeFindings(pg);
    check("a11y", `Brand profile at ${w}px: no serious or critical WCAG 2.2 A/AA issues`, f.length === 0, f.join(" | "));
    if (w === 375) { const o = await widthOffenders(pg); check("layout", "Brand profile at 375px: nothing wider than the screen", o.length === 0, o.join(", ")); }
    await shot(pg, `reviews-brand-profile-${w}`);
  }
  // Staff hide (reason required) and restore, through the staff API with two-factor staff tokens.
  staff = staffTokens();
  at = "step 20: const listed = await call(staff.ceo.token, 'GET', '/admin/v1";
  const listed = await call(staff.ceo.token, "GET", "/admin/v1/escrow/reviews?status=flagged&direction=brand");
  const rid = listed.json?.reviews?.find((x) => x.orderId === orderId)?.id;
  at = "step 21: const noReason = await call(staff.ceo.token, 'POST', `/admin";
  const noReason = await call(staff.ceo.token, "POST", `/admin/v1/escrow/reviews/${rid}/decision`, { decision: "hide", reason: "" });
  at = "step 22: const hide = await call(staff.ceo.token, 'POST', `/admin/v1/";
  const hide = await call(staff.ceo.token, "POST", `/admin/v1/escrow/reviews/${rid}/decision`, { decision: "hide", reason: "E2E: contact attempt" });
  const gone = (await api("creator", "GET", `/v1/creator/deals/${orderId}/reviews`)).json;
  at = "step 23: const show = await call(staff.ceo.token, 'POST', `/admin/v1/";
  const show = await call(staff.ceo.token, "POST", `/admin/v1/escrow/reviews/${rid}/decision`, { decision: "show", reason: "E2E: checked, fine" });
  const audited = sql(`select count(*) from staff.audit_log where action in ('escrow.review.hidden', 'escrow.review.shown') and metadata->>'reviewId' = '${rid}'`);
  check("reviews", "staff: a reason is required; hide removes the review, restore brings it back; both audited", Boolean(rid) && noReason.status === 400 && hide.status === 200 && !JSON.stringify(gone).includes("phone hidden") && show.status === 200 && audited === "2", `${noReason.status} ${hide.status} ${show.status} audit=${audited}`);
} catch (err) { throw new Error(`${at} → ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`, { cause: err }); }
});

// The disposable database goes back to live money off, as everywhere else.
sql("update escrow.policy_settings set live_money_enabled = false");
check("policy", "live money is switched off again at the end of the run", sql("select live_money_enabled from escrow.policy_settings") === "f");
check("health", "no console errors in the escrow pages", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
check("health", "no 5xx responses from the API", serverErrors.length === 0, serverErrors.slice(0, 3).join(" | "));
await browser.close();
const passed = results.filter((r) => r.ok).length;
appendFileSync(new URL("results.jsonl", here), `${JSON.stringify({ label, phase, at: new Date().toISOString(), passed, failed: results.length - passed, results })}\n`);
console.log(JSON.stringify({ label, phase, passed, failed: results.length - passed }));
if (passed < results.length) process.exitCode = 1;
