# 04 — Performance Benchmark Report

## 1. Frontend build (`cd frontend && npx vite build`, 18.51 s, exit 0)

| Chunk | Size | gzip | Loaded when |
|---|---|---|---|
| `index-*.js` (app shell, landing, auth, shared UI, motion, zod, TanStack Query) | **798.58 kB** | **238.01 kB** | every visit, including the landing page |
| `StaffPortal-*.js` | 381.20 kB | 98.05 kB | `/_omega_` only (lazy) |
| `Dashboard-*.js` | 374.43 kB | 94.43 kB | after sign-in (lazy) |
| `CreatorLinkIcons-*.js` | 29.54 kB | — | lazy |
| `PaddlePay-*.js` | 1.89 kB | — | lazy |
| CSS | 159.42 kB | 24.51 kB | every visit |

Build warnings: chunk > 500 kB; zod "A comment" annotations; Node `DEP0205 module.register()`.

**PERF-002:** a first-time visitor downloads ~238 kB gzip of JavaScript before the hero renders (the SPA renders
client-side; `index.html` has no static hero). The hero heading starts at `opacity: 0` and fades in over 0.7 s
(`LandingTop.tsx:90`), which further delays the Largest Contentful Paint. Lighthouse / Core Web Vitals were **not
measured** (no Lighthouse in the toolchain; Not Tested) — the LCP effect is an inference from the code.

## 2. API latency baselines (local, 10 concurrent users, `audit-logs/load-stages.log`)

| | p50 | p95 | p99 |
|---|---|---|---|
| All endpoints | 14 ms | 47 ms | 90 ms |
| `GET /v1/approaches?campaignId` | 13 ms | 15 ms | 27 ms |

At 250 users the search endpoints dominate (p95 ≈ 9 s, report 05). Each request also performs one rate-limit counter
write in PostgreSQL (`PostgresRateLimiter`), which is part of every baseline above.

## 3. Database query plans

See report 07 §3. Summary: text and typo search use GIN/trigram indexes (2–8 ms at 1.4k–26k documents); browse without
text is a sequential scan + top-N sort (35 ms at 26k); exact totals via `count(*) over()` cost grows with the number of
matches (56 ms for 4,104 matches) — PERF-003.

## 4. In-suite performance checks (integration suite)

`PERF-03 20 concurrent clients × 10 searches: throughput, latency and errors` — passed (6.3 s wall time).

## 5. Not measured

- Lighthouse / Web Vitals (LCP, INP, CLS) on desktop and a throttled mobile profile — Not Tested.
- Cold-start time of the Vercel function (`icn1`) — Not Tested (would need production invocations).
- Production build of the API (`tsx` was used locally; Vercel bundles it) — numbers above include tsx's runtime cost.

## 6. Stage 4 (26 Dec, commit `189825b`)

- Production build (`NODE_ENV=production npx vite build`): main chunk **763.15 kB / 228.27 kB gzip**, down from the
  `799.17 / 238.26` baseline; the same as after Stage 3. The creator portal and the order pages are separate chunks
  (`CreatorPortal` 49.65 kB, `Orders` 59.01 kB), so they add nothing to the main chunk.
- Marketplace money path (service + database, 1,000 orders): `05-load-stress-spike-soak-scalability.md` §8; query
  plans at volume: §8.2 there. Web vitals (LCP/INP/CLS) were not measured in Stage 4 (no Preview deployment).

