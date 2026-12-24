# MUSHIN — Product, UX, CRO & Technical Audit (Part A, Checkpoint 0)

Date: 24 Dec 2026 · Mode: read-only (code, local build, read-only requests to www.mushiniq.com). Every point is tagged
**FACT** (seen in code, build output or a live response, with the location) or **ASSUMPTION** (judgement or industry
pattern, to be checked with real users or analytics). No analytics data was available to this audit, so no conversion
rate is quoted.

Counts: 24 FACT, 9 ASSUMPTION.

## 1. Positioning and first screen

| # | Observation | Tag | Evidence |
|---|---|---|---|
| A1 | Headline "Your entire influencer program, finally in one workflow."; sub-line "Find Pakistan-based creators, check the evidence behind every profile, and run campaigns without the spreadsheet chaos." | FACT | `frontend/src/app/components/landing/LandingTop.tsx:90-96` |
| A2 | The hero has one call to action, "Apply for Early Access", which opens the free-trial call-back form; there is no direct "Create account" in the hero (it appears at the bottom as "or create an account") | FACT | `LandingTop.tsx:78,99-101`, `LandingBottom.tsx` |
| A3 | The trial form first requires sign-in ("Sign in to request your trial"), then asks for account email, name, business, phone, best time to call, purpose (all optional except email) | FACT | `public/FreeTrial.tsx:92-103` |
| A4 | Trials are approval-only after a call (14 days / 1,000 credits) | FACT | owner decision 8 Dec; `LandingBottom.tsx` "Try MUSHIN after a short call with our team. No card needed." |
| A5 | Sign-in before applying, then waiting for a call, is a two-step wait before a brand sees any value; for a self-serve tool this usually loses most visitors between click and first search | ASSUMPTION | industry pattern; measure with funnel events (B1) |
| A6 | No customer logos, testimonials, case studies or numbers of creators/brands on the landing page | FACT | `grep -i "testimonial\|trusted by\|case stud" landing/*.tsx` → 0 |
| A7 | The live showcase uses real catalogue creators (showcase + IQ) | FACT | owner decision 23 Nov; `LandingShowcase.tsx` |
| A8 | "Built for Pakistan's creator economy" badge + PKR context, but **prices are in US dollars** ("Prices in US dollars.") | FACT | `LandingBottom.tsx` |
| A9 | Pakistani SMB buyers compare in PKR; showing PKR equivalents (as the bank-transfer page already does in practice) would reduce price friction | ASSUMPTION | — |

## 2. Pricing and checkout

| # | Observation | Tag | Evidence |
|---|---|---|---|
| B1 | Plans $17 / $30 / $50 (live DB 0134), monthly credits that reset; top-up credits never expire | FACT | `LandingBottom.tsx` copy; migration 0134 |
| B2 | Card checkout through Paddle is switched off until the Paddle account is verified; bank transfer (HBL QR in `frontend/public/pay-hbl-qr.png`) with staff confirmation is the working path | FACT | owner decision; `public/` listing |
| B3 | When plans cannot be fetched the section shows "Plans could not be loaded." with no retry or fallback prices | FACT | `LandingBottom.tsx` |
| B4 | `/v1/public/plans` is edge-cached (`Cache-Control: public, max-age=300`, `X-Vercel-Cache: HIT` on the second request) | FACT | live `curl -D -` |
| B5 | A manual bank-transfer step delays activation until staff confirm; buyers who pay late in the evening wait until the next working session | ASSUMPTION | — |

## 3. Discoverability and sharing

| # | Observation | Tag | Evidence |
|---|---|---|---|
| C1 | `https://www.mushiniq.com/robots.txt` → `404`; `/sitemap.xml` → `404` | FACT | live `curl` |
| C2 | `index.html` has `<title>` and `meta description`, but no Open Graph / Twitter tags and no canonical link; shared links on WhatsApp/LinkedIn show no preview card | FACT | `frontend/index.html` |
| C3 | The whole site is a client-rendered SPA (hash routes); public pages (pricing, terms, privacy) are not separate crawlable URLs | FACT | `static-routes.ts`, `vite.config.ts` |
| C4 | For a B2B tool sold by referral and WhatsApp, the missing preview card costs more than the missing SEO | ASSUMPTION | — |

## 4. Speed of the first screen

| # | Observation | Tag | Evidence |
|---|---|---|---|
| D1 | First visit downloads the 798.6 kB (238 kB gzip) main chunk before anything is drawn | FACT | `vite build` output (report 04) |
| D2 | The hero heading starts at `opacity: 0` and fades in over 0.7 s after JS runs | FACT | `LandingTop.tsx:90` |
| D3 | On a mid-range Android phone over 4G in Pakistan the hero likely appears after 2.5–4 s (LCP "needs improvement") | ASSUMPTION | not measured (no Lighthouse run) |

## 5. Accessibility (WCAG 2.2 AA)

| # | Observation | Tag | Evidence |
|---|---|---|---|
| E1 | `#06B6D4` text on white is **2.43:1** (AA needs 4.5:1). Confirmed text instances: shortlist drawer "N selected" chip (`dashboard/ShortlistDrawer.tsx:178`, on a 15 % cyan tint) and the "Add to N / Nothing to save yet" line (`ShortlistDrawer.tsx:207`, white drawer) | FACT | contrast computed; backgrounds read in code |
| E2 | Most cyan text uses `cyan-700`/`cyan-800` on light backgrounds (5.36:1 and above, passes) or `cyan-400` on navy `#0A0F24` (7.82:1, passes) | FACT | grep of `text-cyan-*` with backgrounds |
| E3 | `#06B6D4` icons on light backgrounds (e.g. `StaffPasswordReset.tsx:31`, `SearchModule.tsx:627` spinner) are below the 3:1 non-text minimum where they carry meaning | FACT (ratio) / ASSUMPTION (which are meaningful) | — |
| E4 | `text-slate-400` (2.56:1 on white) appears on 28 text elements in customer pages; some are disabled/placeholder text (exempt), the rest fail AA | FACT (count) / ASSUMPTION (split) | `grep` in `dashboard`, `auth`, `public` |
| E5 | Interactive icons carry `aria-label`s (e.g. shortlist button `SearchCreatorCard.tsx:129`); decorative icons are `aria-hidden` | FACT | code |
| E6 | The E2E runner includes axe-core checks, but it was not run in this audit (report 02) | FACT | `scripts/e2e-customer/package.json` |

## 6. Inside the product (signed-in)

| # | Observation | Tag | Evidence |
|---|---|---|---|
| F1 | Customer navigation: overview, search, lists, campaigns, messages, billing, settings, support, approach | FACT | `static-routes.ts:7` |
| F2 | Searches that find nothing are free; every search shows its credit cost and needs confirmation (`confirmedCost`) | FACT | `search-charge.int.test.ts` ZR-01..05 |
| F3 | A creator's own video price shows on search cards and staff Creator Checks; the price column in lists and the "own price" line in the campaign roster are written but **not committed or deployed** | FACT | `git status` (report 10) |
| F4 | Range prices ("100k–250k") recorded by staff never reach cards, lists or the price filter — only an exact whole-number Video price does | FACT | `0142_creator_rate_catalogue.sql:189` (FUNC-002) |
| F5 | Find New Creators and Approach replies depend on the background worker, which is not running in production; customers see queued jobs and late replies | FACT | REL-001 |
| F6 | Brands value "contactable" most: 343 of 882 searchable creators had a reachable contact on 24 Nov | FACT (dated) | owner record 24 Nov |

## 7. Prioritized roadmap

| Priority | Item | Type | Effort |
|---|---|---|---|
| **P0 quick win** | Fix E1 contrast (two lines in `ShortlistDrawer.tsx`: use `text-cyan-700` / `text-cyan-800`) | a11y defect | Low |
| **P0 quick win** | Add `robots.txt`, `sitemap.xml` (public routes) and Open Graph/Twitter tags + a 1200×630 preview image | discoverability | Low |
| **P0 quick win** | "Plans could not be loaded" → retry button and static fallback prices | error state | Low |
| P0 (owner decision) | Offer "Create account and search free" (zero-result searches already free) next to "Apply for Early Access" in the hero | CRO | Low code, needs owner OK on trial policy |
| P1 | Commit + deploy the price column / own-price line, and show range labels (FUNC-002) | feature completion | Low–Med |
| P1 | Run a worker (REL-001) so Find New Creators and replies are not stuck | ops | Med |
| P1 | Split the main chunk: lazy-load the landing page's motion/showcase, keep the hero static and visible at first paint (no `opacity: 0` start) | performance | Med |
| P2 | PKR equivalents next to USD prices | CRO | Low |
| P2 | Social proof block once the owner has permission from paying brands | CRO | Low (content) |
| P2 | Replace remaining `text-slate-400` body text on white with `slate-500` (4.76:1) | a11y | Low |

## 8. Phase 2A plan check (creator portal) — points the owner must confirm before any build

1. **Migration number collision (FACT):** the brief puts Phase 2A in migration `0154`, but
   `0154_fix_rate_inquiry_claim_conflict.sql` already exists locally (not yet on live). Phase 2A must start at `0155`, and
   `0154` should be applied live first so numbering stays linear.
2. **Facebook (FACT):** `gcp.creator_profiles_platform_check` allows only `instagram`, `tiktok`, `youtube`; adding
   `facebook` needs a constraint change plus every enum in `packages/contracts` and the search projection.
3. **Nothing of Phase 2A/2B exists yet (FACT):** no `creator_accounts`, `creator_claim_tokens`, `deals_orders`,
   `escrow_ledger`, `PaymentRailAdapter`. The portal and escrow are new modules, not a refactor.
4. **YouTube policy (FACT, standing rule):** creator-side YouTube verification must use the official OAuth/API, never
   scraping.
5. **Escrow (ASSUMPTION about regulation):** holding brand money for creators needs a licensed payment partner in Pakistan
   (SBP rules) and a tax position (withholding) before any code; these are founder decisions, listed in report 12.

The architecture documents (`docs/architecture/creator-identity-verification.md`,
`docs/architecture/creator-escrow-marketplace.md`) belong to Checkpoint 2 and were **not** written: the brief asks to
pause after Checkpoint 0 for confirmation.
