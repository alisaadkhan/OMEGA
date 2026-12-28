# Creator identity verification (scope Part B)

| Field | Value |
|---|---|
| Document ID | MUSHIN-ARCH-01 |
| Version | 0.2 |
| Created / last updated | 2026-12-25 (CP-4 `b9e0cb5`, as `creator-portal-phase-2a.md`) / 2026-12-28 |
| Status | Draft for owner review |
| Owner role | Engineering |
| Audience | Engineers, staff reviewers, owner |

Status, 28 Dec 2026: **built locally** on `feat/overnight-2026-12-24` (Stage 2, migrations 0156 and 0158), tested on
the disposable cluster `127.0.0.1:54331`, **not** on staging or live. Every switch that reaches outside MUSHIN is off and
fails closed: `CREATOR_CLAIM_LINKS=off`, `CREATOR_BIO_FETCH=off`, no `YOUTUBE_OAUTH_CLIENT_ID` / `_SECRET`. Formerly
`creator-portal-phase-2a.md` (the 25 Dec foundation note).

## Threat model

The asset is a creator's catalogue profile: whoever verifies it sees brand messages, sets rates and is paid through
escrow. The attacker is a signed-in MUSHIN user (anyone can sign up) who wants someone else's profile.

| Threat | Defence | Where |
|---|---|---|
| A forwarded outreach email (a manager, an agency, anyone the email reached) | A claim link proves inbox access, not identity. Instant Tier 1 only when the signed-in email is confirmed by the identity provider and equals the address the outreach went to (compared by hash). Otherwise the claim is downgraded to another proof, the attempt is counted and logged, the link is revoked at the 3rd mismatch, and a notice for the original address is recorded (logged only; no email is sent). | `claim-state.ts` `tier1Decision`, `claims.ts` |
| A stolen or replayed claim link | Only the SHA-256 is stored; at most 14 days; used once even with two requests at the same moment (`creator.consume_claim_token`); a revoked link is never consumed. | 0156, 0158 §3 |
| A parody or look-alike handle | Checked fresh on every automatic path (never read from a stored reason a later step could overwrite); a look-alike goes to staff. | `claims.ts` |
| Two people verifying one account at the same moment | The social account's row is locked; the second finds the first's verified claim and becomes a dispute. A partial unique index allows one verified owner per social account. | `claims.ts` `verify`, 0156 |
| An edited screenshot | Screenshots never verify by themselves: staff decide in `/_omega_` Creator Claims, with two-factor sign-in, against the proof they can see. The bytes must really be PNG, JPEG or WebP of the claimed type; files sit in the private `creator-proofs` bucket. | `verification.ts` `readScreenshot`, `staff-routes.ts` |
| A bio code posted by someone else (a comment, a visitor post) | Only the profile's own description in the page head counts; a code anywhere else on the page goes to a person. A redirect to another account fails. | `verification.ts` `bioHasCode` |
| A bio link that only mentions someone else ("photos by @…"), or a link the claimant put in their own verified bio | A link never verifies an account by itself (security review, 26 Dec): every link result goes to staff with the evidence URL. | `methods.ts` `scan` |
| An agency link hub listing many creators | Proves nothing; goes to staff. | `verification.ts` `scanAnchor` |
| Server-side request forgery through a creator-supplied link | See "Link fetching" below. | `safe-fetch.ts` |
| A protected minor | Never verified automatically: a staff-reviewed proof is required. | 0158 §7, `claims.ts` |
| Raising measured numbers | Followers, engagement, badges, minor status, account type and reliability can never be set by a creator; drafts accept only bio, languages, city, country, niches, rates, demographics, portfolio, availability and brand safety. | `claim-state.ts` `LOCKED_FIELDS`, 0156 |
| An unverified claimant reading private data | Business email, negotiated rates, brand messages, notes and balances are for verified owners only, never while disputed; emails are masked (`b***@g***.com`). | `claim-state.ts` |
| Guessing codes or links | Rate limits: claim 10 an hour, verify 20 an hour per person; one-time codes are 48 hours and single use. | `rate-limit`, 0158 §4 |

Every attempt is written to the append-only `creator.verification_attempts`; every staff decision to
`staff.audit_log`.

## Progressive state machine

One claim per (creator account, social account). The transition table exists twice and is compared pair by pair (64
pairs) by `creator-portal.int.test.ts`: `CLAIM_TRANSITIONS` in `claim-state.ts` and `creator.claim_transition_allowed`
in 0156. Drawing: `docs/project-documentation/diagrams/state-creator-claim.mmd`.

```
unverified ──► pending_review ──► verified_anchor ──► disputed_claim / suspended
    │               ▲   │                ▲
    └──► verified_anchor / disputed_claim / rejected ──► (rejected → pending_review: appeal)
linked_pending (extra account) ──► auto_verified_via_anchor │ verified_anchor │ pending_review │ disputed │ rejected
auto_verified_via_anchor ──► verified_anchor (proved directly) │ disputed_claim │ rejected │ suspended
disputed_claim ──► verified_anchor │ rejected │ suspended        suspended ──► verified_anchor │ rejected
```

A claim is born `unverified` (or `linked_pending` for an extra account of a creator who already has a verified
anchor), never verified. Becoming `verified_anchor` or `auto_verified_via_anchor` needs a proof receipt of the same
method; the database refuses it otherwise (0156 `claims_guard`). `auto_verified_via_anchor` is allowed by the
database but no code enters it today (see Anchor-and-Link rules). Adding a 2nd to 4th account never changes the
anchor's state.

## Decision tree: which proof

```
Claim link from an outreach email?
 ├─ yes: signed-in email confirmed by the provider AND equal to the outreach address?
 │        ├─ yes, and the claimant is the owner ─────────────► Tier 1: verified_anchor
 │        └─ no (or an authorized manager) ──────────────────► downgraded: choose a proof below
 └─ no
Platform sign-in available (YouTube with youtube.readonly)?
 ├─ yes: the signed-in channel id is the listed account ─────► Tier 2: verified_anchor (access token used once, never stored)
 └─ Instagram, TikTok, Facebook: unavailable until those platforms' app review
Is this an extra account of a creator with a verified anchor?
 ├─ yes: this account's bio links back to the verified one ──► Tier 3A: pending_review, staff confirm with the link
 │        only the verified account links here (one way) ────► pending_review (or add the link back and check again)
 │        a link hub listing many creators ──────────────────► pending_review (proves nothing)
 │        link-in-bio page not read (CREATOR_BIO_FETCH off) ─► pending_review (a person opens it)
 └─ no
Can the creator post a one-time MUSHIN-XXXXXX code?
 ├─ by DM to MUSHIN's account ────────────────────────────────► Tier 3B: staff type the code they received
 ├─ in the profile's own bio (CREATOR_BIO_FETCH on) ──────────► Tier 3C: found → verified; elsewhere on page → staff
 └─ no
Screenshot of the account's settings or analytics ────────────► Tier 3D: staff decide (two-factor)
Look-alike handle, protected minor, or a second verified claimant at any step ──► staff (pending_review or disputed_claim)
```

## Anchor-and-Link rules

- **A link never verifies an account by itself** (security review, 26 Dec). A link from the claimant's own verified
  bio proves nothing (they control it), and a link back from the claimed account may be a mention of someone else
  that was there before the claim. Every link result goes to staff with the evidence; a bio code (3C) verifies at once.
- The database would allow auto-verification only from the **same creator account's own verified anchor** (0156);
  the code does not use it today, so `auto_verified_via_anchor` is never entered.
- The claimed account's bio is checked for a link back first; then the anchor's bio and the links MUSHIN already holds
  for it, with no network request.
- A link-in-bio page is opened only with `CREATOR_BIO_FETCH=on`, through the safe fetcher; a hub that lists many
  different creators' accounts proves nothing.
- The proof receipt keeps the public URL that links the two accounts.
- A creator-submitted extra account stays hidden from brands until a verified claim exists on it (0158 §1).

## Link fetching (SSRF defences)

`apps/api/src/modules/creator-portal/safe-fetch.ts`: https only; allow-listed hosts (platform profile hosts for bio
codes); every DNS answer must be a public unicast address (no private, loopback, link-local or metadata, carrier-grade
NAT, multicast, reserved or IPv4-mapped ranges); the connection is pinned to the address that was checked, so a
second DNS answer cannot rebind it; at most 3 redirects, each checked the same way; 5 s timeout; 512 KB cap; text
content types only. Off unless `CREATOR_BIO_FETCH=on`; then checks fall back to a person.

## Token and data retention

| What | Kept | Never kept |
|---|---|---|
| Claim link | SHA-256, attempt count, used / revoked time; at most 14 days valid | the link itself |
| DM / bio codes | SHA-256, 48 hours, used once | the code |
| Platform sign-in (Tier 2) | the platform's account id and a hash of the provider subject in the proof receipt | access or refresh tokens (used once, then dropped) |
| OAuth state | nothing server side: HMAC-signed, bound to claim and account, 10 minutes | — |
| Proof receipts | append-only for every role, the owner included | OAuth tokens |
| Screenshots | private bucket `creator-proofs`, read by staff through the API | public URLs |
| Mismatch notices | `creator.security_events` (logged only) | nothing is emailed yet |

## Where the code is

| Part | File |
|---|---|
| Pure rules (states, Tier 1 decision, masking, locked fields, tokens) | `apps/api/src/modules/creator-portal/claim-state.ts` |
| Claim service (start, claim link, the one place a claim becomes verified) | `claims.ts`, `repository.ts` |
| Proof methods 2, 3A–3D | `methods.ts`, `verification.ts` |
| Safe fetcher | `safe-fetch.ts` |
| Contact-leak scanner | `contact-leakage.ts` |
| `/_omega_` Creator Claims, Demographics, Contact-sharing queues | `staff-routes.ts` |
| Schema | `packages/db/migrations/0156_creator_portal_foundation.sql`, `0158_creator_portal_completion.sql` (Supabase mirrors byte-identical) |

## Tests

`creator-portal.test.ts`, `verification.test.ts` (unit); `creator-portal.int.test.ts`, `portal-flow.int.test.ts`,
`portal-security.int.test.ts` (`:54331`): all 64 transition pairs, zero auto-claim, proof rules, one verified owner,
anchor rule, append-only proofs, locked draft fields, token single use under concurrency, 14-day cap, RLS own rows
only, forwarded-link trap, look-alikes, protected minors, SSRF address checks. Current counts are in
`docs/project-documentation/14-requirements-traceability-matrix.md`.

## Not done

| Item | State |
|---|---|
| Instagram, TikTok and Facebook sign-in (Tier 2) | BLOCKED: needs each platform's app review and credentials |
| YouTube sign-in on a real account | NOT RUN: needs `YOUTUBE_OAUTH_CLIENT_ID` / `_SECRET` (owner) |
| Claim link in outreach emails (`CREATOR_CLAIM_LINKS`) | NEEDS APPROVAL: outbound email content |
| Link-hub and bio-code fetching (`CREATOR_BIO_FETCH`) | NEEDS APPROVAL |
| Sending the mismatch notice by email | Not built: recorded only |
| 0156 / 0158 on staging or live | NEEDS APPROVAL |

## Revision history

| Version | Date | Change |
|---|---|---|
| 0.1 | 2026-12-25 | Foundation note `creator-portal-phase-2a.md` (CP-4) |
| 0.2 | 2026-12-28 | Renamed and rewritten after the scope comparison: threat model, state machine, decision tree, Anchor-and-Link rules (a link never verifies by itself), SSRF, token retention, not-done list |
