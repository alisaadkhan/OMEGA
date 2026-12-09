/* global process, console, setTimeout, URL */
// Visual check of the staff console (local only): signs in as the seeded CEO, confirms with Chrome's virtual passkey,
// then saves a full-page screenshot of every console section, and of each design file in LOOK_DESIGNS (optional), into
// <E2E_STAFF_OUT>/look/. Used to compare the built pages with the owner's designs.  Usage: node look.mjs <label>
import { readFileSync, readdirSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { generate } from "otplib";

const out = process.env.E2E_STAFF_OUT ?? join(tmpdir(), "mushin-e2e-staff");
const dir = join(out, "look");
mkdirSync(dir, { recursive: true });
const staff = JSON.parse(readFileSync(join(out, "staff.json"), "utf8"));
const APP = "http://localhost:5174";
const harness = createRequire(new URL("../e2e-customer/package.json", import.meta.url));
const { chromium } = harness("playwright-core");
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });

// Designs first: they need no server.
if (process.env.LOOK_DESIGNS) {
  const page = await ctx.newPage();
  for (const f of readdirSync(process.env.LOOK_DESIGNS).filter((n) => n.endsWith(".html"))) {
    await page.goto(pathToFileURL(join(process.env.LOOK_DESIGNS, f)).href, { waitUntil: "load", timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await page.screenshot({ path: join(dir, `design-${f.replace(/\.html$/, "")}.png`), fullPage: true }).catch((e) => console.log("design shot failed", f, e.message));
    console.log("design", f);
  }
  await page.close();
}

const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("response", (r) => { if (r.status() >= 500 && r.url().includes("/api/")) errors.push(`${r.status()} ${r.url()}`); });
await p.goto(`${APP}/_omega_`);
await p.getByLabel("Work Email").waitFor({ timeout: 30000 });
await new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 1500));
await p.getByLabel("Work Email").fill(staff.super1.email);
await p.getByLabel("Password", { exact: true }).fill(staff.super1.password);
await p.getByRole("button", { name: "Sign In", exact: true }).click();
await p.getByLabel("6-Digit Authenticator Code").waitFor({ timeout: 20000 });
await p.getByLabel("6-Digit Authenticator Code").fill(await generate({ secret: staff.super1.totpSecret }));
await p.getByRole("button", { name: "Verify Code", exact: true }).click();
const nav = p.getByRole("navigation").first();
await nav.waitFor({ timeout: 30000 });
const open = async (name) => { await nav.getByRole("button", { name, exact: true }).click(); await p.waitForTimeout(2500); };
const cdp = await ctx.newCDPSession(p);
await cdp.send("WebAuthn.enable");
await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
await open("Settings");
await p.getByLabel("Your current password").fill(staff.super1.password).catch(() => {}); // owner, 9 Dec: password, then the device prompt
await p.getByLabel("Name for the new passkey").fill("Look virtual key").catch(() => {});
await p.getByRole("button", { name: "Add passkey" }).click().catch(() => {});
await p.getByText("Look virtual key").first().waitFor({ timeout: 20000 }).catch(() => {});
await p.getByRole("button", { name: "Confirm key" }).click().catch(() => {});
await p.waitForTimeout(3000);

const sections = (process.env.LOOK_SECTIONS ?? "").split(",").filter(Boolean);
const names = sections.length ? sections : await nav.getByRole("button").evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label") || b.textContent?.trim() || "").filter(Boolean));
for (const name of names) {
  try {
    await open(name);
    await p.screenshot({ path: join(dir, `app-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.png`), fullPage: true });
    console.log("app", name);
  } catch (e) {
    console.log("app shot failed", name, e.message.split("\n")[0]);
  }
}
console.log("errors:", JSON.stringify([...new Set(errors)].slice(0, 20)));
console.log("screenshots in", dir);
await browser.close();
