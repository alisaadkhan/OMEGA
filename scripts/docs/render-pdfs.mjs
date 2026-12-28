/* global process, console, URL -- Node script */
// Renders the documentation PDFs in docs/project-documentation/pdf/ from the Markdown sources (overnight CP-8, 25 Dec;
// edition 0.2 in Stage 6, 26 Dec).
// Uses the locally installed Chrome through the playwright-core already installed for the customer E2E suite; it
// installs nothing and makes no network request. Mermaid / PlantUML sources are printed as source text: no diagram
// renderer is installed (visual diagram rendering is BLOCKED until the owner approves one).
// Usage: node scripts/docs/render-pdfs.mjs   (CHROME_PATH overrides the Chrome location)
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../..", import.meta.url));
// The edition printed on every title page and page header; change it with the documents' own version (Stage 6, 26 Dec).
const EDITION = { version: "0.2", date: "2026-12-26", long: "26 December 2026" };
const docs = join(repo, "docs/project-documentation");
const out = join(docs, "pdf");
const { chromium } = createRequire(join(repo, "scripts/e2e-customer/package.json"))("playwright-core");

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Code spans are set aside first, so "*" or "**" inside code (paths like `escrow/*.int.test.ts`) is never read as
// emphasis; single-asterisk *italic* was printed with its asterisks until 26 Dec (Stage 6 page check).
const inline = (s) => {
  const codes = [];
  return esc(s)
    .replace(/`([^`]+)`/g, (_, c) => `\uE000${codes.push(c) - 1}\uE000`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\w*\\])\*(?=\S)([^*]*?\S)\*(?![\w*])/g, "$1<em>$2</em>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "[image: $1]")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "<span class=\"link\">$1</span>")
    // Break points after / . _ - so a file name wraps between its parts ("lifecycle." | "test"), never mid-part.
    .replace(/\uE000(\d+)\uE000/g, (_, n) => `<code>${codes[n].replace(/([/._-])/g, "$1<wbr>")}</code>`);
};
const cells = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));

/** Minimal Markdown: headings, paragraphs, lists, tables, fenced code, block quotes. Enough for these documents. */
function markdown(src, idPrefix) {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const body = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) body.push(lines[i]);
      html.push(`<pre>${esc(body.join("\n"))}</pre>`);
      i++;
    } else if (/^#{1,6} /.test(line)) {
      const level = Math.min(line.match(/^#+/)[0].length + 1, 6);
      html.push(`<h${level} id="${idPrefix}-${i}">${inline(line.replace(/^#+ /, ""))}</h${level}>`);
      i++;
    } else if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      html.push(`<table><thead><tr>${head.map((h) => `<th>${inline(h)}</th>`).join("")}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${inline(c).replace(/&lt;br&gt;/g, "<br>")}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
    } else if (/^\s*([-*]|\d+\.) /.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      for (; i < lines.length && (/^\s*([-*]|\d+\.) /.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length)); i++) {
        if (/^\s*([-*]|\d+\.) /.test(lines[i])) items.push(lines[i].replace(/^\s*([-*]|\d+\.) /, ""));
        else items[items.length - 1] += ` ${lines[i].trim()}`;
      }
      const tag = ordered ? "ol" : "ul";
      html.push(`<${tag}>${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${tag}>`);
    } else if (/^>\s?/.test(line)) {
      const body = [];
      for (; i < lines.length && /^>\s?/.test(lines[i]); i++) body.push(lines[i].replace(/^>\s?/, ""));
      html.push(`<blockquote>${inline(body.join(" "))}</blockquote>`);
    } else if (line.trim() === "") {
      i++;
    } else {
      const body = [];
      for (; i < lines.length && lines[i].trim() !== "" && !/^(#{1,6} |```|\s*\||\s*([-*]|\d+\.) |>)/.test(lines[i]); i++) body.push(lines[i]);
      html.push(`<p>${inline(body.join(" "))}</p>`);
    }
  }
  return html.join("\n");
}

const css = `
  @page { size: A4; margin: 18mm 14mm 18mm 14mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; font-size: 9.5pt; color: #111; line-height: 1.4; }
  h1 { font-size: 20pt; margin: 0 0 6pt; } h2 { font-size: 15pt; margin: 18pt 0 6pt; border-bottom: 1px solid #ccc; }
  h3 { font-size: 12pt; margin: 12pt 0 4pt; } h4, h5, h6 { font-size: 10.5pt; margin: 10pt 0 4pt; }
  /* A heading never ends a page, and its first paragraph stays with what follows (the dictionary's "RLS: …" line and
     its table); 36 headings were left alone at a page bottom in the 25 Dec files. */
  h1, h2, h3, h4, h5, h6 { break-after: avoid; break-inside: avoid; }
  h2 + p, h3 + p, h4 + p { break-after: avoid; }
  table { border-collapse: collapse; width: 100%; margin: 6pt 0; table-layout: auto; }
  thead { display: table-header-group; } tr { page-break-inside: avoid; }
  /* break-word, not anywhere: a column is never squeezed below one whole word ("C-1" and "Technical" were split, 25 Dec).
     Code wraps at its <wbr> points after / . _ - (break-word too: "breakit.mj|s" and "lifecycle.t|est" were split until
     26 Dec); a part longer than its column still breaks rather than overflow. */
  th, td { border: 1px solid #bbb; padding: 3pt 4pt; vertical-align: top; text-align: left; overflow-wrap: break-word; }
  th { background: #eef1f6; }
  code { font-family: Consolas, "Courier New", monospace; font-size: 8.5pt; background: #f3f3f3; padding: 0 2pt; overflow-wrap: break-word; }
  pre { font-family: Consolas, "Courier New", monospace; font-size: 8pt; background: #f6f6f6; border: 1px solid #ddd; padding: 6pt; white-space: pre-wrap; overflow-wrap: anywhere; }
  .doc { page-break-before: always; } .title { page-break-after: always; padding-top: 60mm; }
  .title h1 { font-size: 28pt; } .meta { color: #444; } .toc li { margin: 2pt 0; } .note { color: #8a4b00; }
  .link { text-decoration: underline; }`;

const read = (p) => readFileSync(join(repo, p), "utf8");
const diagramFiles = readdirSync(join(docs, "diagrams")).filter((f) => /\.(mmd|puml)$/.test(f)).sort();
const diagramSection = () =>
  `<h2>Diagram sources</h2><p class="note">Not rendered (NEEDS APPROVAL): no Mermaid or PlantUML renderer is installed, and
  installing or running one needs the owner's approval. The editable sources below are authoritative and were checked against
  the code and a database at migration 0161 on 26 Dec; render them with any Mermaid / PlantUML tool.</p>` +
  diagramFiles.map((f) => `<h3>${esc(f)}</h3><pre>${esc(read(`docs/project-documentation/diagrams/${f}`))}</pre>`).join("");

const pd = (f) => `docs/project-documentation/${f}`;
const dictionary = readdirSync(join(docs, "18-data-dictionary")).sort().map((f) => pd(`18-data-dictionary/${f}`));
const created = readdirSync(docs).filter((f) => /^\d\d-.*\.md$/.test(f)).sort().map(pd);
const packs = [
  { file: "MUSHIN-Project-Documentation-Complete.pdf", title: "MUSHIN project documentation: complete pack", parts: [...created.flatMap((f) => (f.endsWith("17-database-design.md") ? [f, ...dictionary] : [f]))], diagrams: true },
  { file: "MUSHIN-Charter-Vision-Business-Case.pdf", title: "Project charter, vision and business case", parts: ["01-project-charter.md", "02-product-vision-and-scope.md", "03-business-case.md", "05-stakeholder-analysis.md", "06-assumptions-constraints-dependencies.md"].map(pd) },
  { file: "MUSHIN-Feasibility-Study.pdf", title: "Feasibility study", parts: [pd("04-feasibility-study.md"), pd("07-risk-register.md")] },
  { file: "MUSHIN-Product-Requirements.pdf", title: "Product requirements (frontend register)", parts: ["docs/design/FRONTEND_REQUIREMENTS.md", pd("02-product-vision-and-scope.md")] },
  { file: "MUSHIN-Software-Requirements-Specification.pdf", title: "Software requirements specification", parts: [pd("10-software-requirements-specification.md"), pd("08-glossary-and-domain-model.md")] },
  { file: "MUSHIN-Use-Cases-and-Diagram-Pack.pdf", title: "Use cases and diagram pack", parts: ["docs/roles/ROLES_MATRIX_OVERVIEW.md"], diagrams: true },
  { file: "MUSHIN-Architecture-and-UML-Pack.pdf", title: "System architecture and UML pack", parts: [pd("15-system-architecture.md"), pd("17-database-design.md")], diagrams: true },
  { file: "MUSHIN-Database-and-API-Specification.pdf", title: "Database and API specification", parts: [pd("17-database-design.md"), ...dictionary, pd("19-api-route-inventory.md"), pd("32-environment-variables.md")] },
  { file: "MUSHIN-Security-and-Privacy.pdf", title: "Security and privacy assessment", parts: [pd("23-security-architecture-and-access-control.md"), pd("24-threat-model.md"), pd("25-privacy-and-data-protection.md")] },
  { file: "MUSHIN-QA-and-Test-Strategy.pdf", title: "QA and test strategy", parts: ["docs/completion/TEST_REGISTER.md", "docs/completion/E2E_COVERAGE_MATRIX.md", "docs/audit/02-functional-and-e2e-report.md"] },
  { file: "MUSHIN-Performance-Load-Capacity.pdf", title: "Performance, load and capacity", parts: [pd("28-performance-and-capacity-test-plan.md"), "docs/audit/05-load-stress-spike-soak-scalability.md"] },
  { file: "MUSHIN-Reliability-Operations-DR.pdf", title: "Reliability, operations and disaster recovery", parts: ["docs/audit/06-reliability-and-resilience-report.md", "docs/completion/RUNBOOK.md"] },
  { file: "MUSHIN-User-and-Admin-Guides.pdf", title: "User, administrator and support guides", parts: ["docs/roles/USER_ROLE_GUIDE.md", "docs/roles/ADMIN_AND_STAFF_ROLES_GUIDE.md", "docs/roles/SUPPORT_ROLE_GUIDE.md"] },
  { file: "MUSHIN-Documentation-Traceability-and-Gap-Report.pdf", title: "Documentation traceability and gap report", parts: [pd("00-documentation-index.md"), pd("14-requirements-traceability-matrix.md"), pd("99-traceability-and-gap-report.md")] },
];
// Created documents end in 99; keep the gap report in the complete pack after the numbered documents.
packs[0].parts.push(pd("99-traceability-and-gap-report.md"));
packs[0].parts = [...new Set(packs[0].parts)];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const results = [];
for (const pack of packs) {
  const sections = pack.parts.map((p, n) => {
    const src = read(p);
    const title = src.match(/^# (.+)$/m)?.[1] ?? p;
    return { p, title, html: `<section class="doc"><p class="meta">Source: <code>${esc(p)}</code></p>${markdown(src, `d${n}`)}</section>` };
  });
  const toc = `<h2>Contents</h2><ol class="toc">${sections.map((s) => `<li>${inline(s.title)} <span class="meta">(${esc(s.p)})</span></li>`).join("")}${pack.diagrams ? "<li>Diagram sources</li>" : ""}</ol>`;
  const page = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
    <div class="title"><h1>${esc(pack.title)}</h1><p class="meta">MUSHIN · documentation ${EDITION.version} · ${EDITION.long} · Status: draft for owner review</p>
    <p class="meta">Rendered from the Markdown sources in the repository (branch feat/overnight-2026-12-24). The Markdown files are authoritative.</p>${toc}</div>
    ${sections.map((s) => s.html).join("\n")}${pack.diagrams ? `<section class="doc">${diagramSection()}</section>` : ""}</body></html>`;
  const tab = await browser.newPage();
  await tab.setContent(page, { waitUntil: "load" });
  await tab.pdf({
    path: join(out, pack.file), format: "A4", printBackground: true, displayHeaderFooter: true,
    margin: { top: "18mm", bottom: "18mm", left: "14mm", right: "14mm" },
    headerTemplate: `<div style="font-size:7pt;color:#666;width:100%;padding:0 14mm;">MUSHIN · ${esc(pack.title)} · v${EDITION.version} · ${EDITION.date}</div>`,
    footerTemplate: `<div style="font-size:7pt;color:#666;width:100%;padding:0 14mm;text-align:right;">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>`,
  });
  await tab.close();
  results.push({ file: pack.file, documents: sections.length });
}
await browser.close();
console.log(JSON.stringify(results));
