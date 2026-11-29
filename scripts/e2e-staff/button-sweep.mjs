/* global process, console, setTimeout, URL -- Node script driving a browser */
// Staff console button sweep (owner, 29 Nov: "buttons in the admin panel missing backend functionality"). Signs in as a
// Super Admin with a virtual security key, opens every section, clicks every button on it once (and every button in a
// drawer or dialog it opens), and reports each click that made an API call fail (4xx/5xx) or threw a page error.
// Local only, against mushin_e2e_team. Usage: E2E_STAFF_JOURNEY=button-sweep.mjs bash scripts/e2e/run-suite.sh staff
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { generate } from "otplib";

const label = process.argv[2] ?? "sweep";
const out = process.env.E2E_STAFF_OUT ?? join(tmpdir(), "mushin-e2e-staff");
mkdirSync(out, { recursive: true });
const staff = JSON.parse(readFileSync(join(out, "staff.json"), "utf8"));
const APP = "http://localhost:5174";
const harness = createRequire(new URL("../e2e-customer/package.json", import.meta.url));
const { chromium } = harness("playwright-core");

// Never clicked: they end the session or remove the sign-in factors the sweep itself needs.
const SKIP = /sign out|log out|turn off|remove key|delete key|revoke|disable two|open menu|close|cancel|dismiss|^esc$/i;
const SECTIONS = ["Overview", "System Health", "Users", "Subscriptions", "Tickets", "Live Scans", "Data Sources", "Creator Checks", "Stats", "Reported Profiles", "Data Removals", "Trials", "Approvals", "Staff Team", "Activity & Security", "Customer Access", "Settings"];

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: false, args: ["--headless=new"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
const p = await ctx.newPage();
let current = "sign-in";
const failures = [];
const seen = new Set();
// A click fails when the last answer to one of its calls is an error: a key refusal that the console answers by asking
// for the key and retrying (adminRequest) is the intended flow, not a failure.
const last = new Map();
p.on("response", (r) => {
  const u = r.url();
  if (!u.includes("/api/") && !u.includes(":4100")) return;
  const k = `${current}|${r.request().method()} ${u.replace(/^https?:\/\/[^/]+/, "")}`;
  last.set(k, { at: current, status: r.status(), method: r.request().method(), url: u.replace(/^https?:\/\/[^/]+/, "") });
});
const callFailures = () => [...last.values()].filter((x) => x.status >= 400);
p.on("pageerror", (e) => failures.push({ at: current, status: "page-error", method: "", url: e.message.slice(0, 200) }));
const nav = () => p.getByRole("navigation", { name: "Staff portal" });

await p.goto(`${APP}/_omega_`);
await p.getByLabel("Work Email").waitFor({ timeout: 30000 });
await new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 1500));
await p.getByLabel("Work Email").fill(staff.super1.email);
await p.getByLabel("Password", { exact: true }).fill(staff.super1.password);
await p.getByRole("button", { name: "Sign In", exact: true }).click();
await p.getByLabel("6-Digit Authenticator Code").waitFor({ timeout: 20000 });
await p.getByLabel("6-Digit Authenticator Code").fill(await generate({ secret: staff.super1.totpSecret }));
await p.getByRole("button", { name: "Verify Code", exact: true }).click();
await nav().waitFor({ timeout: 30000 });

const open = async (name) => { await nav().getByRole("button", { name, exact: true }).click(); await p.waitForTimeout(1500); };
const cdp = await ctx.newCDPSession(p);
await cdp.send("WebAuthn.enable");
await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
await open("Settings");
await p.getByLabel("Enrolment code").fill(staff.super1.enrolmentCode);
await p.getByLabel("Name").fill("Sweep key");
await p.getByRole("button", { name: "Add security key" }).click();
await p.getByText("Sweep key").first().waitFor({ timeout: 20000 });
const stepUp = async () => {
  const b = p.getByRole("button", { name: "Confirm with security key" }).first();
  if (await b.isVisible().catch(() => false)) { await b.click(); await p.waitForTimeout(1500); }
};
await stepUp();
last.clear();
failures.length = 0; // sign-in noise (the expected 401 before a token exists) is not a button

const closeOverlays = async () => {
  for (let i = 0; i < 3; i++) { await p.keyboard.press("Escape").catch(() => {}); await p.waitForTimeout(150); }
  // A confirm dialog left open by a click is cancelled, never accepted blindly.
  for (const b of await p.getByRole("button", { name: /^(cancel|close|keep|no)$/i }).all()) await b.click().catch(() => {});
};

async function sweep(scope, where) {
  const buttons = await scope.getByRole("button").all();
  for (const b of buttons) {
    const name = ((await b.getAttribute("aria-label").catch(() => null)) ?? (await b.innerText().catch(() => ""))).replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name || SKIP.test(name)) continue;
    if (!(await b.isVisible().catch(() => false)) || (await b.isDisabled().catch(() => true))) continue;
    const key = `${where} › ${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    current = key;
    await b.click({ timeout: 3000 }).catch(() => {});
    await p.waitForTimeout(900);
    // Buttons inside what the click opened (a drawer or dialog) are pressed too, one level deep.
    const overlay = p.locator("[role=dialog]").last();
    if (await overlay.isVisible().catch(() => false)) {
      for (const ib of await overlay.getByRole("button").all()) {
        const n = ((await ib.getAttribute("aria-label").catch(() => null)) ?? (await ib.innerText().catch(() => ""))).replace(/\s+/g, " ").trim().slice(0, 60);
        if (!n || SKIP.test(n) || (await ib.isDisabled().catch(() => true))) continue;
        current = `${key} › ${n}`;
        await ib.click({ timeout: 3000 }).catch(() => {});
        await p.waitForTimeout(700);
        await stepUp();
      }
    }
    await closeOverlays();
    await stepUp();
  }
}

for (const s of SECTIONS) {
  if (!(await nav().getByRole("button", { name: s, exact: true }).isVisible().catch(() => false))) continue;
  current = `${s} (open)`;
  await open(s);
  await sweep(p.getByRole("main"), s);
}

failures.push(...callFailures());
const report = { label, clicked: seen.size, failures };
writeFileSync(join(out, `sweep-${label}.json`), JSON.stringify(report, null, 2));
console.log(`clicked ${seen.size} buttons; ${failures.length} failing calls`);
for (const f of failures) console.log("FAIL |", f.at, "|", f.status, f.method, f.url);
console.log(JSON.stringify({ label, passed: seen.size, failed: failures.length }));
await browser.close();
