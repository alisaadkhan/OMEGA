/* global fetch, setTimeout, console, URL -- Node module called by journey.mjs */
// Stage 4 (CP-7, scope §21.4): the staff role-to-capability matrix, generated from the code instead of written by hand.
// Every /admin/v1 route registered with a staff guard is read from apps/api/src/modules (method, path, action), the
// allowed roles from staff/permissions.ts, and each route is called as CEO (super_admin), Admin, Support, a brand, a
// creator and with no token:
//   - a staff role outside the action's list gets 403 FORBIDDEN (and not the two-factor refusal: these tokens have it);
//   - a customer token (brand or creator) and no token get 401: customer roles never grant a staff action;
//   - on read routes (GET) an allowed role gets neither 401 nor 403, and never a 5xx.
// Changes (POST/PUT/PATCH/DELETE) are called only by roles that must be refused, so the guard stops them before the
// handler runs and nothing is written; allowed changes are covered by the journey and the integration tests.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const MODULES = fileURLToPath(new URL("../../apps/api/src/modules/", import.meta.url));
const ZERO = "00000000-0000-4000-8000-000000000000";
const STAFF_ROLES = ["super_admin", "admin", "support"];
// Paths registered in a loop, expanded from the loop's own list (a new loop route fails the check until it is added).
const LOOPS = {
  "/admin/v1/ops/workspaces/:id/${path}": ["/admin/v1/ops/workspaces/:id/suspend", "/admin/v1/ops/workspaces/:id/restore"],
  "/admin/v1/catalogue/creators/:id/${path}": ["/admin/v1/catalogue/creators/:id/hide", "/admin/v1/catalogue/creators/:id/unhide"],
  "${base}/enable": ["/admin/v1/auth/two-factor/enable", "/admin/v1/security/two-factor/enable"],
  "${base}/disable": ["/admin/v1/auth/two-factor/disable", "/admin/v1/security/two-factor/disable"],
};
// Routes before sign-in (the staff route-guards test lists them as public): not part of the matrix.
const SIGN_IN = new Set(["/admin/v1/auth/login", "/admin/v1/auth/totp", "/admin/v1/auth/password/forgot", "/admin/v1/auth/password/reset/check",
  "/admin/v1/auth/password/reset", "/admin/v1/auth/refresh", "/admin/v1/auth/logout"]);
// Declared but used by no route: flagged NEEDS APPROVAL in the CP-6 readiness audit (removal is the owner's call).
const KNOWN_UNUSED = new Set(["staff.security.read"]);

const sources = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  if (statSync(p).isDirectory()) return sources(p);
  return p.endsWith(".ts") && !p.endsWith(".test.ts") && !p.includes("test-fixtures") ? [p] : [];
});

/** action -> allowed roles, from the one source of staff permissions. */
export function readPermissions() {
  const text = readFileSync(join(MODULES, "staff", "permissions.ts"), "utf8");
  const groups = { ALL: STAFF_ROLES, ADMIN: ["admin", "super_admin"], SUPER: ["super_admin"] };
  const body = text.slice(text.indexOf("STAFF_PERMISSIONS = {"), text.indexOf("} as const satisfies"));
  return Object.fromEntries([...body.matchAll(/^\s*"([a-z0-9_.]+)":\s*(ALL|ADMIN|SUPER),/gm)].map((m) => [m[1], groups[m[2]]]));
}

/** Actions checked inside a handler with can(role, "…") (e.g. assigning a ticket to someone else): int-tested, not here. */
export function readHandlerChecks() {
  return new Set(sources(MODULES).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/\bcan\([^,()]+,\s*"([a-z0-9_.]+)"\)/g)].map((m) => m[1])));
}

/** Every /admin/v1 registration: { method, path, action | null, file }. */
export function readRoutes() {
  const re = /app\.(get|post|put|patch|delete)\(\s*(["`])((?:\/admin\/v1|\$\{base\})[^"`]*)\2\s*,\s*(\{[^{}]*\}|[A-Za-z_]+\b)?/g;
  const guard = /preHandler:\s*\[?\s*(?:o\.)?(?:r|requireStaff)\(\s*"([a-z0-9_.]+)"\s*\)/;
  const routes = [];
  for (const file of sources(MODULES)) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(re)) {
      // Options given as a variable (`const staffOnly = { preHandler: requireStaff("…") }`) are read from its declaration.
      const opts = /^[A-Za-z_]+$/.test(m[4] ?? "") ? (new RegExp(`const ${m[4]} = (\\{[^{}]*\\})`).exec(text)?.[1] ?? "") : (m[4] ?? "");
      const action = guard.exec(opts)?.[1] ?? null;
      const paths = m[3].includes("${") ? (LOOPS[m[3]] ?? [`UNEXPANDED ${m[3]}`]) : [m[3]];
      for (const path of paths) routes.push({ method: m[1].toUpperCase(), path, action, file: file.slice(MODULES.length) });
    }
  }
  return routes;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(API, method, path, token) {
  for (let attempt = 0; ; attempt++) {
    const headers = { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(method === "GET" ? {} : { "content-type": "application/json" }) };
    const r = await fetch(`${API}${path.replace(/:[A-Za-z]+/g, ZERO)}`, { method, headers, ...(method === "GET" ? {} : { body: "{}" }) });
    const body = await r.json().catch(() => null);
    if (r.status !== 429 || attempt >= 3) return { status: r.status, code: body?.error?.code ?? null, reason: body?.error?.details?.reason ?? null };
    await sleep(1000 * Math.max(1, Number(r.headers.get("retry-after") ?? 5)));
  }
}

/** Runs the matrix and records its checks; writes the generated matrix to <out>/role-matrix-<label>.json. */
export async function roleMatrix({ API, out, label, check, tokens }) {
  const perms = readPermissions();
  const all = readRoutes();
  const unexpanded = all.filter((r) => r.path.startsWith("UNEXPANDED"));
  const unguarded = all.filter((r) => !r.action && !SIGN_IN.has(r.path) && !r.path.startsWith("UNEXPANDED"));
  const unknown = all.filter((r) => r.action && !perms[r.action]);
  const guarded = all.filter((r) => r.action && perms[r.action]);
  check("roles", "every /admin/v1 route outside sign-in names a known staff action (none unguarded, none unknown, every loop expanded)",
    unexpanded.length + unguarded.length + unknown.length === 0, [...unexpanded, ...unguarded, ...unknown].map((r) => `${r.method} ${r.path} (${r.file})`).join(", "));
  const inHandler = readHandlerChecks();
  const used = new Set([...guarded.map((r) => r.action), ...inHandler]);
  const unusedActions = Object.keys(perms).filter((a) => !used.has(a) && !KNOWN_UNUSED.has(a));
  check("roles", "every declared staff action is used by a route or a handler check (except the known staff.security.read)", unusedActions.length === 0, unusedActions.join(", "));

  const failures = [];
  const rows = [];
  let refusals = 0, readsAllowed = 0, changesAllowedNotCalled = 0;
  for (const r of guarded) {
    const allowed = perms[r.action];
    const row = { method: r.method, path: r.path, action: r.action, allowed, results: {} };
    for (const role of STAFF_ROLES) {
      if (allowed.includes(role)) {
        if (r.method !== "GET") { row.results[role] = "allowed (change: not called)"; changesAllowedNotCalled++; continue; }
        const x = await call(API, r.method, r.path, tokens[role]);
        row.results[role] = x.status;
        readsAllowed++;
        if (x.status === 401 || x.status === 403 || x.status >= 500) failures.push(`${role} ${r.method} ${r.path} → ${x.status} ${x.code ?? ""} ${x.reason ?? ""}`);
      } else {
        const x = await call(API, r.method, r.path, tokens[role]);
        row.results[role] = x.status;
        refusals++;
        if (x.status !== 403 || x.code !== "FORBIDDEN" || x.reason === "two_factor_required") failures.push(`${role} ${r.method} ${r.path} → ${x.status} ${x.code ?? ""} ${x.reason ?? ""} (expected 403)`);
      }
    }
    for (const who of ["brand", "creator", "none"]) {
      const x = await call(API, r.method, r.path, who === "none" ? null : tokens[who]);
      row.results[who] = x.status;
      refusals++;
      if (x.status !== 401) failures.push(`${who} ${r.method} ${r.path} → ${x.status} ${x.code ?? ""} (expected 401)`);
    }
    rows.push(row);
  }
  writeFileSync(join(out, `role-matrix-${label}.json`), JSON.stringify({ at: new Date().toISOString(), routes: rows.length, refusals, readsAllowed, changesAllowedNotCalled,
    handlerChecks: [...inHandler].sort(), failures, rows }, null, 1));
  console.log(`role matrix: ${rows.length} staff routes, ${refusals} refusals checked, ${readsAllowed} allowed reads checked, ${changesAllowedNotCalled} allowed changes not called`);
  check("roles", `generated matrix: ${rows.length} staff routes; every refused role gets 403, every customer token and no token 401, every allowed read neither (and no 5xx)`,
    failures.length === 0, `${failures.length} wrong: ${failures.slice(0, 6).join(" | ")}`);
}
