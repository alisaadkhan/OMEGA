# YouTube catalogue expansion runbook

This workflow uses the official YouTube Data API only. It does not call Apify, Serper, or an LLM. YouTube quota is the
only provider limit. A Pakistan region search is a discovery hint, not evidence that a creator lives in Pakistan.

## Refresh every active YouTube profile

From the repository root, with the local catalogue running on port 54330, first apply pending repository migrations:

```powershell
node --import tsx scripts/catalog/migrate-local.ts --db mushin_catalog_v4
```

Then run the refresh:

```powershell
node --env-file=.env --import tsx scripts/catalog/youtube-refresh.ts --db mushin_catalog_v4
```

The script processes profiles in descending subscriber order. It reserves three quota units per channel and pauses at a
maximum of 9,000 units in a rolling 24-hour window. Read `resumeWithOrderAsOf` from its JSON report and pass that same
timestamp as `--order-as-of` when continuing. Refreshed rows are skipped on resume, including when their current
subscriber count moves them to a different tier. If the database was seeded with a different catalogue name, pass that
local name with `--db` to both commands.

This refresh disables LLM calls and avatar downloads, has no Apify client, and writes API response archives only to the
local catalogue storage path. It applies the existing YouTube retention cleanup and rebuilds the local search projection
after processing.

## Find macro creators and their linked socials

Run `scripts/catalog/youtube-candidates.ts` with the local catalogue running. By default it rotates through 80 broad
Pakistan vertical queries from MUSHIN's query matrix; custom niche and language queries can be passed with `--queries`.
The script reserves quota for its channel-detail calls and caps recorded use at 9,000 units in a rolling 24-hour window.
It includes channels below 10K subscribers by default, so search results can contribute nano and emerging creators.
Candidate order is 1M+, 100K-1M, 50K-100K, 10K-50K, then smaller or hidden counts. The output
manifest must be written outside the repository to a new filename. It contains YouTube candidate URLs plus direct
Instagram, TikTok, and YouTube URLs found in each channel description. Those cross-links are marked
`youtube_channel_description` and `unverified`; review identity and Pakistan evidence before attaching them to a
creator. The manifest includes a 30-day deletion deadline, and seed mode refuses an expired manifest.

To add API-only candidates through the same MUSHIN profile pipeline, pass the manifest to `youtube-refresh.ts`:

```powershell
node --env-file=.env --import tsx scripts/catalog/youtube-refresh.ts --db mushin_catalog_v4 `
  --candidate-manifest "$env:TEMP\mushin-youtube-candidates.json" --limit 1000 --quota-units 9000
```

Candidates already stored are skipped, so rerunning the command resumes at the next candidate. The refresh reserves
three quota units per profile and stops at the shared rolling quota ceiling. Keep the manifest outside the repository
and delete it by its `deleteAfter` time.

YouTube `seed` through `scripts/catalog/build.ts` remains a separate, higher-cost enrichment workflow. It is blocked for
these manifests unless an operator explicitly supplies `--allow-enrichment` after approving any other provider use and
spend. Keep it disabled under an API-only run.

## Continuation state — 11 December 2026

- The resumable manifest is preserved outside the repository at
  `C:\Users\SAAD\AppData\Local\MUSHIN\catalogue\mushin-youtube-candidates-20261210.json`. It has 746 entries and
  the preserved SHA-256 is `75CC9CC4D00C73F94B4EBD232F133F4F40A9AE9044FE8D89E0ADF658FC97A879`. The prior run reported 40
  already added and 706 remaining; let the normal ingestion workflow skip stored creators instead of replaying them.
- Its `deleteAfter` is **9 January 2027, 17:46 UTC** (22:46 Pakistan time). Keep the file until processing finishes or
  that deadline, whichever comes first; do not place it in Git.
- The last reported rolling usage was **8,999 of the authorized 9,000 units**. Current quota is **unknown**: no API call
  or quota reset was assumed during this continuation. Check the database/provider-call ledger before resuming and stop
  at 9,000 units.
- PostgreSQL was unreachable on ports 5432–5440 and 54321–54340. The safe local worker launcher also failed to connect
  to `127.0.0.1:54330`, before starting queues. No migrations or catalog counts were read, and no YouTube refresh ran.
  The earlier counts (Instagram 443, TikTok 68, YouTube 1,026) remain an unverified prior baseline, not a current count.
- Instagram and TikTok were not expanded. The current authorization permits YouTube API use only, and no authorized
  Instagram/TikTok data source is configured for this task. Do not use Apify, Serper, scraping, or another provider to
  fill the gap. Resume only after the owner approves a suitable official API/source or supplies permitted profile URLs
  for manual provenance review.
- The catalogue already records language as `creator_attribute_evidence` with its source and status; use that evidence
  to measure language coverage rather than adding a duplicate language column. Cross-platform profile links extracted
  from YouTube About/video-description data keep their `youtube_channel_description` provenance. Staff can also attach a
  manually reviewed link from an existing profile in Creator Checks; it is not fetched or identity-merged automatically.

## Completion state — 16 December 2026

- The live macro-first refresh processed all 890 profiles due at its resume cutoff: 874 refreshed, 16 unavailable, 0 failed. Retention cleanup and PostgreSQL search-index reconciliation completed. The 818 remaining active YouTube profiles were already current at the refresh cutoff.
- The rolling 24-hour YouTube ledger ended at **5,139 / 9,000 units**. The saved 746-entry manifest was checked through the same API-only pipeline; all **746 / 746 URLs were already stored**, so no duplicate profile calls were made.
- Current active profile counts: Instagram **390**, TikTok **40**, YouTube **1,708**. Searchable counts in the PostgreSQL projection: Instagram **24**, TikTok **6**, YouTube **178**.
- Paid-provider spend was **$0**. No Apify, Serper, LLM, email, or paid hosting was used. The worker remains a local operator-run process; no always-on host was provisioned. No Instagram or TikTok expansion ran.
- The saved manifest remains outside Git until its existing expiry. A future discovery pass should first check the provider-call ledger and query uniqueness against stored canonical URLs, then resume macro-first through this API-only workflow. The prior 11 Dec quota and “706 remaining” state above is superseded by this result.
