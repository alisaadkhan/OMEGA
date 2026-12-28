/* global process, console, URL -- Node script */
// Read-only generator for three reference documents in docs/project-documentation/ (overnight CP-8, 25 Dec 2026):
//   18-data-dictionary/<schema>.md  from a migrated PostgreSQL database (pg_catalog + information_schema)
//   19-api-route-inventory.md       from a static scan of apps/api/src (route registrations, never a running API)
//   32-environment-variables.md     from packages/core/src/config-schema.ts (names, required/default; never values)
// Usage: node scripts/docs/generate-reference-docs.mjs <postgres-url of a disposable, fully migrated database>
// It only runs SELECT statements and writes Markdown. Point it at a test database, never at live.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const out = join(repo, "docs/project-documentation");
const dbUrl = process.argv[2];
if (!dbUrl) throw new Error("usage: generate-reference-docs.mjs <postgres-url>");
const psql = process.env.PSQL ?? "psql";
const head = execFileSync("git", ["-C", repo, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
const today = new Date().toISOString().slice(0, 10);
const md = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
// Long text is cut to n characters and ends with "…", so a cut note never reads as a finished sentence.
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function query(sql) {
  const text = execFileSync(psql, [dbUrl, "-X", "-At", "-F", "\t", "-c", sql], { encoding: "utf8", maxBuffer: 64 << 20 });
  return text.split(/\r?\n/).filter(Boolean).map((l) => l.split("\t"));
}

// ── 18: data dictionary ────────────────────────────────────────────────────────────────────────────────────────
const documented = ["wp", "gcp", "platform", "staff", "creator", "escrow", "catalog_build", "public"];
const inList = documented.map((s) => `'${s}'`).join(",");
const migration = query("select max(name) from platform.schema_migrations")[0]?.[0] ?? "unknown";
const tables = query(`select n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity, coalesce(obj_description(c.oid,'pg_class'),''),
  (select count(*) from pg_policies p where p.schemaname=n.nspname and p.tablename=c.relname),
  (select count(*) from pg_index i where i.indrelid=c.oid),
  (select string_agg(t.tgname, ', ' order by t.tgname) from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal)
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and n.nspname in (${inList}) order by 1,2`);
const cols = query(`select table_schema, table_name, column_name, case when data_type='USER-DEFINED' then udt_name when data_type='ARRAY' then udt_name else data_type end,
  is_nullable, coalesce(column_default,''), coalesce(col_description((quote_ident(table_schema)||'.'||quote_ident(table_name))::regclass, ordinal_position),'')
  from information_schema.columns where table_schema in (${inList}) order by table_schema, table_name, ordinal_position`);
const cons = query(`select n.nspname, c.relname, k.contype, pg_get_constraintdef(k.oid) from pg_constraint k join pg_class c on c.oid=k.conrelid
  join pg_namespace n on n.oid=c.relnamespace where n.nspname in (${inList}) and k.contype in ('p','f','u','c') order by 1,2,3,4`);
const key = (s, t) => `${s}.${t}`;
const colsBy = Map.groupBy(cols, (r) => key(r[0], r[1]));
const consBy = Map.groupBy(cons, (r) => key(r[0], r[1]));
const sensitive = /(email|phone|password|secret|token|totp|_enc|encrypted|sealed|ip_address|iban|account_number|address)/i;
mkdirSync(join(out, "18-data-dictionary"), { recursive: true });
const schemaRows = [];
for (const [schema, list] of Map.groupBy(tables, (r) => r[0])) {
  const lines = [`# Data dictionary: \`${schema}\` schema`, "",
    `Generated ${today} from the disposable test database (migrations up to \`${migration}\`), commit \`${head}\`, by`,
    "`scripts/docs/generate-reference-docs.mjs`. Types, nullability, defaults, keys, RLS and triggers are read from the",
    "database catalogue (Verified). \"Sensitive?\" is a name-based flag for review, not a classification (Proposed).",
    "Long defaults, comments and checks are cut and end with \"…\"; the migration files hold the full text.", ""];
  for (const [, table, rls, force, comment, policies, indexes, triggers] of list) {
    lines.push(`## \`${schema}.${table}\``, "");
    if (comment) lines.push(md(comment), "");
    lines.push(`RLS: ${rls === "t" ? `on${force === "t" ? " (forced)" : ""}, ${policies} policies` : "off"} · indexes: ${indexes}${triggers ? ` · triggers: ${md(triggers)}` : ""}`, "");
    lines.push("| Column | Type | Null | Default | Sensitive? | Comment |", "|---|---|---|---|---|---|");
    for (const [, , name, type, nullable, def, ccomment] of colsBy.get(key(schema, table)) ?? [])
      lines.push(`| \`${name}\` | ${md(type)} | ${nullable === "YES" ? "yes" : "no"} | ${def ? `\`${cut(md(def), 60)}\`` : ""} | ${sensitive.test(name) ? "review" : ""} | ${cut(md(ccomment), 160)} |`);
    const k = consBy.get(key(schema, table)) ?? [];
    if (k.length) lines.push("", ...k.map(([, , type, def]) => `- ${{ p: "Primary key", f: "Foreign key", u: "Unique", c: "Check" }[type]}: \`${cut(md(def), 800)}\``));
    lines.push("");
  }
  writeFileSync(join(out, "18-data-dictionary", `${schema}.md`), lines.join("\n"));
  schemaRows.push(`| [\`${schema}\`](18-data-dictionary/${schema}.md) | ${list.length} | ${list.filter((r) => r[2] === "t").length} |`);
}

// ── 19: API route inventory ────────────────────────────────────────────────────────────────────────────────────
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(join(repo, "apps/api/src")).filter((f) => f.endsWith(".ts") && !/\.test\.ts$|test-|testing/.test(f));
const routeRe = /\b\w+\.(get|post|put|patch|delete)\(\s*["'`](\/[^"'`]*)["'`]\s*,\s*([^\n]*)/g;
const routes = [];
for (const f of files) {
  const src = readFileSync(f, "utf8");
  for (const m of src.matchAll(routeRe)) {
    const opts = m[3].startsWith("async") ? "" : cut(m[3].split(/,\s*async|\s*async\s*\(/)[0].trim(), 90);
    const line = src.slice(0, m.index).split("\n").length;
    routes.push({ method: m[1].toUpperCase(), path: m[2], opts, at: `${relative(repo, f).replace(/\\/g, "/")}:${line}` });
  }
}
routes.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
const group = (p) => (p.startsWith("/admin/") ? "Staff console (`/admin/v1`)" : p.startsWith("/v1/") ? "Customer API (`/v1`)" : "Health, webhooks and test-only");
const api = [`# API route inventory`, "",
  `Generated ${today} from a static scan of \`apps/api/src\` (route registrations; test files excluded), commit \`${head}\`.`,
  "\"Route options\" is the second argument as written in the source: `guards.customer` (signed-in customer),",
  "`guards.idempotent` (needs an Idempotency-Key), staff permission helpers, or a variable defined in the same file.",
  "An empty cell means no route-level guard; such routes are public or authenticate in the handler (webhook signatures).",
  "Read the source line before relying on a row. Request and response schemas are in `packages/contracts` (Verified).", ""];
for (const [g, list] of Map.groupBy(routes, (r) => group(r.path))) {
  api.push(`## ${g} — ${list.length} routes`, "", "| Method | Path | Route options | Source |", "|---|---|---|---|");
  for (const r of list) api.push(`| ${r.method} | \`${md(r.path)}\` | ${r.opts ? `\`${md(r.opts)}\`` : ""} | \`${r.at}\` |`);
  api.push("");
}
writeFileSync(join(out, "19-api-route-inventory.md"), api.join("\n"));

// ── 32: environment variables ──────────────────────────────────────────────────────────────────────────────────
const schemaSrc = readFileSync(join(repo, "packages/core/src/config-schema.ts"), "utf8").split(/\r?\n/);
const sections = [["sharedObject", "API and worker"], ["apiSchema", "API only"], ["workerSchema", "Worker only"]];
let current = "";
let comment = [];
const envRows = [];
const secretName = /(KEY|SECRET|TOKEN|PASS|PASSWORD|DSN|PRIVATE|CREDENTIAL)/;
for (const line of schemaSrc) {
  const s = sections.find(([n]) => line.startsWith(`export const ${n}`));
  if (s) current = s[1];
  const c = line.match(/^\s+\/\/\s?(.*)$/);
  if (c) { comment.push(c[1]); continue; }
  const v = line.match(/^\s+([A-Z][A-Z0-9_]+):\s*(.*)$/);
  if (v && current) {
    const [, name, rest] = v;
    const secret = secretName.test(name) || /postgresUrl|encryptionKey/.test(rest);
    const def = rest.match(/\.default\(([^)]*)\)/)?.[1];
    const need = /\.optional\(\)|\.default\(/.test(rest) ? (def !== undefined ? "default" : "optional") : "required (or validated below)";
    envRows.push(`| \`${name}\` | ${current} | ${need} | ${def !== undefined && !secret ? `\`${cut(md(def), 50)}\`` : secret ? "(secret: never documented)" : ""} | ${cut(md(comment.join(" ")), 200)} |`);
  }
  if (!c) comment = [];
}
writeFileSync(join(out, "32-environment-variables.md"), [`# Environment variables (names only)`, "",
  `Generated ${today} from \`packages/core/src/config-schema.ts\`, commit \`${head}\`. Values are never read or printed.`,
  "Cross-field rules (production refusals, paired settings) live in the schema's `superRefine` blocks and are not",
  "summarised here; read them before changing production settings. Secret-looking names are flagged by name only.",
  "Notes longer than 200 characters are cut and end with \"…\"; the schema file holds the full comment.", "",
  "| Variable | Used by | Required? | Default | Notes from the source |", "|---|---|---|---|---|", ...envRows, ""].join("\n"));

console.log(JSON.stringify({ migration, schemas: schemaRows.length, tables: tables.length, columns: cols.length, routes: routes.length, env: envRows.length, schemaRows }));
