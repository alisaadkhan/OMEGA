# Creator portal — Phase 2A foundation (overnight CP-4, 25 Dec 2026)

Status: **foundation only, local only.** Migration 0156 is applied to the disposable test cluster (127.0.0.1:54331)
and **not** to staging or live. No route, screen, email or job uses it yet, so it has no effect on the running product.

## What exists

| Part | Where | Enforced by |
|---|---|---|
| `creator` schema: `accounts`, `claims`, `verification_proofs`, `claim_tokens`, `profile_drafts` | `packages/db/migrations/0156_creator_portal_foundation.sql` (+ Supabase mirror `20261001000156_…`, byte-identical) | the database |
| Claim state machine, private-data rule, email masking, claim-token generation, forwarded-email trap (Tier 1 decision), locked fields | `apps/api/src/modules/creator-portal/claim-state.ts` | code, mirrored by the database |
| Contact-leakage scanner and masking | `apps/api/src/modules/creator-portal/contact-leakage.ts` | code |

### Rules the database enforces (spec Part B)

- **Zero auto-claim**: a claim is born `unverified` (or `linked_pending` for an extra account of a creator who already
  has a verified anchor), never verified.
- **No verification without proof**: becoming `verified_anchor` / `auto_verified_via_anchor` needs a proof receipt of the
  same method; swapping a verified claim's method or anchor needs its own proof too.
- **Proof receipts are append-only** for every role, the owner included. They store the platform's account id and a
  hash of the provider subject, never OAuth tokens. DM and screenshot proofs need a reviewing staff member; anchor-link
  proofs need the public URL that links the accounts.
- **One verified owner per social account** (partial unique index); a second claimant can only wait or be disputed.
- **Anchor auto-verification** only from the same creator account's own verified anchor.
- **One transition table** (`creator.claim_transition_allowed`), identical to `CLAIM_TRANSITIONS` in code; a claim's
  account, social account and relationship (owner / authorized manager) never change.
- **Claim tokens**: stored as SHA-256 only, at most 14 days, single use under concurrency
  (`creator.consume_claim_token`), never edited after use.
- **Drafts** are private and accept only `bio, languages, city, country, niches, rates, demographics, portfolio,
  availability, brand_safety`; followers, engagement, badges, minor status, account type and reliability metrics
  cannot be staged.
- **Access**: forced RLS on every table; a signed-in person (`mushin_app` with `app.user_id`) reads only their own
  account, claims and drafts and can write nothing; tokens and proofs are unreadable to the app role; all writes go
  through the API's system role after its own checks.

### State machine

```
unverified ──► pending_review ──► verified_anchor ──► disputed_claim / suspended
    │               ▲   │                ▲
    └──► verified_anchor / disputed_claim / rejected ──► (rejected → pending_review: appeal)
linked_pending (extra account) ──► auto_verified_via_anchor │ verified_anchor │ pending_review │ disputed │ rejected
auto_verified_via_anchor ──► verified_anchor (proved directly) │ disputed_claim │ rejected │ suspended
disputed_claim ──► verified_anchor │ rejected │ suspended        suspended ──► verified_anchor │ rejected
```

Adding a 2nd–4th account never changes the anchor's state: each extra account has its own claim.

## Tests (Verified, 25 Dec)

- `creator-portal.test.ts` (unit, 28): state rules, private-data rule, token shape and hash, Tier 1 exact-match and
  downgrade with notice, masking, locked fields, scanner finds 13 leak forms and leaves 6 false-positive cases alone.
- `creator-portal.int.test.ts` (54331, 11): all 64 transition pairs equal in SQL and code; zero auto-claim; proof
  rules; refused moves and identity changes; one verified owner; anchor rule; append-only proofs; locked draft fields;
  token single use with two simultaneous requests (exactly one wins); 14-day cap and expiry; RLS own-rows only.
- Existing `rls.int`, `migrate.int`, `env.int` still pass with the new schema.

## Not done (NOT RUN / next steps)

| Spec item | State |
|---|---|
| `/creator/*` screens (claim, onboarding, studio, profile, rates, demographics, portfolio, messages, settings) | not started |
| Dual-role sign-up toggle and role switcher; Creator Agreement acceptance gate (2026-12-14 terms untouched) | not started |
| Claim CTA in outreach emails | not started (needs owner approval: outbound email content) |
| Tier 2 OAuth adapters (YouTube `youtube.readonly`; Meta / TikTok flags) | not started; needs app credentials and platform review |
| Tier 3A link scan, 3B DM, 3C bio code, 3D screenshot queue in `/_omega_` → Creator Claims | not started; schema ready |
| Facebook as a 4th platform (enums, validators, badges, ingestion) | not started: touches existing catalogue code paths; needs its own checkpoint |
| Security notice email to the original address on a mismatched claim | decision made in code (`notifyOriginalAddress`); sending not built |
| Live / staging migration | **NEEDS APPROVAL** (0155 and 0156 are local only) |
