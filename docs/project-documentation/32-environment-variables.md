# Environment variables (names only)

Generated 2026-12-28 from `packages/core/src/config-schema.ts`, commit `70abc87`. Values are never read or printed.
Cross-field rules (production refusals, paired settings) live in the schema's `superRefine` blocks and are not
summarised here; read them before changing production settings. Secret-looking names are flagged by name only.
Notes longer than 200 characters are cut and end with "…"; the schema file holds the full comment.

| Variable | Used by | Required? | Default | Notes from the source |
|---|---|---|---|---|
| `NODE_ENV` | API and worker | required (or validated below) |  |  |
| `LOG_LEVEL` | API and worker | required (or validated below) |  |  |
| `APP_URL` | API and worker | default | `"http://localhost:5173"` |  |
| `PUBLIC_API_URL` | API and worker | default | `"http://localhost:4000"` |  |
| `API_PATH_PREFIX` | API and worker | default | `""` | Path the host mounts the API under (Vercel: /api; the rewrite keeps the path). Empty: the API is at its root. |
| `DATABASE_SSL_CA_FILE` | API and worker | optional |  |  |
| `PADDLE_API_KEY` | API and worker | optional | (secret: never documented) |  |
| `PADDLE_CLIENT_TOKEN` | API and worker | optional | (secret: never documented) |  |
| `PADDLE_WEBHOOK_SECRET` | API and worker | optional | (secret: never documented) |  |
| `PADDLE_SANDBOX_API_KEY` | API and worker | optional | (secret: never documented) | The sandbox set may sit beside the live one (owner, 7 Dec): PADDLE_ENVIRONMENT=sandbox uses it, production never does. |
| `PADDLE_API_SANDBOX_KEY` | API and worker | optional | (secret: never documented) |  |
| `PADDLE_SANDBOX_CLIENT_TOKEN` | API and worker | optional | (secret: never documented) |  |
| `PADDLE_SANDBOX_WEBHOOK_SECRET` | API and worker | optional | (secret: never documented) |  |
| `PADDLE_ENVIRONMENT` | API and worker | default | `"sandbox"` |  |
| `MOCK_PADDLE_WEBHOOK_SECRET` | API and worker | optional | (secret: never documented) |  |
| `CATALOG_SEARCH_BACKEND` | API and worker | default | `"postgres"` |  |
| `SEARCH_PROFILE` | API and worker | default | `"v1"` | Owner decision 2026-10-20: v1 is the frozen query understanding (default until a rating round accepts v2). |
| `TRIAL_ACTIVATION` | API and worker | default | `"approval"` | Owner decision 2026-10-19: a free trial starts only when staff approve it. "automatic" restores trial-at-sign-up. |
| `YOUTUBE_DERIVED_METRICS` | API and worker | default | `"on"` | MUSHIN-derived metrics from YouTube API data (DATA-004). Owner override 2026-11-04 (execution directive Stage 1 §3): on, accepting the YouTube API Services Developer Policies risk; "off" restores the… |
| `ENRICHMENT_ATTRIBUTE_POLICY` | API and worker | default | `"evidence"` | How enrichment stores niche, country and city (owner instruction 2026-10-26), separate from SEARCH_PROFILE (which only chooses query understanding). "evidence": stored from evidence with provenance;… |
| `YOUTUBE_CONTENT_EVIDENCE` | API and worker | default | `"on"` | YouTube video titles/descriptions as niche, city and language evidence, and contacts read from a channel's description (Developer Policies III.E.4.h, YouTube Terms "collect information that might ide… |
| `YOUTUBE_DESCRIPTION_CONTACTS` | API and worker | default | `"on"` |  |
| `YOUTUBE_API_CALLS` | API and worker | default | `"off"` | Owner decision 2026-10-26: no new YouTube Data API calls (channel fetches, video search, audience) while the YouTube policy decision is pending. Off withholds the key from every YouTube adapter, so n… |
| `NICHE_SEMANTIC` | API and worker | default | `"on"` | Semantic (AI) niche reading when the rules cannot read the evidence clearly; needs a configured LLM. |
| `AUDIENCE_SOURCES` | API and worker | required (or validated below) |  | Audience estimate sources, comma-separated; empty (the default) turns the feature off. Only "youtube" exists, and it may be enabled only once MUSHIN may derive metrics from YouTube API data (Develope… |
| `MEILISEARCH_HOST` | API and worker | optional |  |  |
| `MEILISEARCH_API_KEY` | API and worker | optional | (secret: never documented) |  |
| `MEILISEARCH_SEARCH_KEY` | API and worker | optional | (secret: never documented) |  |
| `MEILISEARCH_INDEX_PREFIX` | API and worker | default | `""` |  |
| `GEMINI_API_KEY` | API and worker | optional | (secret: never documented) | Gemini (main provider, owner decision 2026-10-26) through its OpenAI-compatible endpoint. No model or price is assumed: set both from https://ai.google.dev/gemini-api/docs/models and /pricing. GEMINI… |
| `GEMINI_MODEL` | API and worker | optional |  |  |
| `GEMINI_BASE_URL` | API and worker | default | `"https://generativelanguage.googleapis.com/v1beta…` |  |
| `GEMINI_PRICE_IN_PER_MTOK` | API and worker | optional |  |  |
| `GEMINI_PRICE_OUT_PER_MTOK` | API and worker | optional |  |  |
| `GEMINI_BILLING` | API and worker | optional |  | "free_accepted": the owner knowingly uses an unpaid-tier key (decision 2026-11-02), accepting that Google may use the prompts. |
| `GEMINI_RPM` | API and worker | default | `10` | At most this many Gemini requests per minute (free tier: 10); over it, the next provider answers instead. |
| `OLLAMA_API_KEY` | API and worker | optional | (secret: never documented) | Ollama Cloud gpt-oss:20b pay-as-you-go price (ollama.com/pricing, checked 2026-10-14). Plans include usage credits, but usage is still recorded at the per-token price so paid fallback traffic is neve… |
| `OLLAMA_BASE_URL` | API and worker | default | `"https://ollama.com/v1"` |  |
| `OLLAMA_MODEL` | API and worker | default | `"gpt-oss:20b"` |  |
| `OLLAMA_PRICE_IN_PER_MTOK` | API and worker | default | `0.07` |  |
| `OLLAMA_PRICE_OUT_PER_MTOK` | API and worker | default | `0.3` |  |
| `GROQ_API_KEY` | API and worker | optional | (secret: never documented) | Groq (owner added a key 2026-11-03): OpenAI-compatible, tried after Gemini and before Ollama. Prices are Groq's published gpt-oss-120b on-demand rates (USD per million tokens, assumed from groq.com/p… |
| `GROQ_API_KEY_1` | API and worker | optional | (secret: never documented) | Groq keys 1–5 (owner directive 2026-11-15): key 1 (GROQ_API_KEY is its old name) answers first, the next key when it is rate-limited. Groq's limits are per organisation, so another key adds capacity… |
| `GROQ_API_KEY_2` | API and worker | optional | (secret: never documented) |  |
| `GROQ_API_KEY_3` | API and worker | optional | (secret: never documented) |  |
| `GROQ_API_KEY_4` | API and worker | optional | (secret: never documented) |  |
| `GROQ_API_KEY_5` | API and worker | optional | (secret: never documented) |  |
| `GROQ_BASE_URL` | API and worker | optional |  |  |
| `GROQ_MODEL` | API and worker | optional |  |  |
| `GROQ_PRICE_IN_PER_MTOK` | API and worker | optional |  |  |
| `GROQ_PRICE_OUT_PER_MTOK` | API and worker | optional |  |  |
| `OPENROUTER_API_KEY` | API and worker | optional | (secret: never documented) | OpenRouter (owner decision 2026-11-15): OpenAI-compatible fallback after Groq, so a Groq rate limit or daily cap fails over at once. Comma-separated models, tried in order; prices are OpenRouter's li… |
| `OPENROUTER_BASE_URL` | API and worker | default | `"https://openrouter.ai/api/v1"` |  |
| `OPENROUTER_MODELS` | API and worker | default | `"openai/gpt-oss-120b,google/gemini-2.5-flash"` |  |
| `OPENROUTER_PRICE_IN_PER_MTOK` | API and worker | optional |  |  |
| `OPENROUTER_PRICE_OUT_PER_MTOK` | API and worker | optional |  |  |
| `YEPAPI_API_KEY` | API and worker | optional | (secret: never documented) | YepAPI (owner, 17 Nov): OpenAI-compatible gateway (docs.yepapi.com/ai-models/chat-completions), tried after Groq and before OpenRouter. Paid: at least $0.01 per call plus per-token rates, so spend is… |
| `YEPAPI_BASE_URL` | API and worker | default | `"https://api.yepapi.com/v1/ai"` |  |
| `YEPAPI_MODELS` | API and worker | default | `"openai/gpt-oss-120b"` |  |
| `LLM_PROVIDER` | API and worker | optional |  | The preferred provider (owner .env 2026-11-04: LLM_PROVIDER=groq). It is tried first; LLM_MODEL / LLM_BASE_URL apply to it when its own GROQ_/GEMINI_/OLLAMA_ variable is not set. Groq's model default… |
| `LLM_MODEL` | API and worker | optional |  |  |
| `LLM_BASE_URL` | API and worker | optional |  |  |
| `LLM_MONTHLY_BUDGET_USD` | API and worker | optional |  | Monthly cap on hosted-LLM spend across Gemini and Ollama (USD). Required in production (owner decision 2026-10-14); local and staging use USD 5 when unset. 0 refuses every AI call; no value disables… |
| `GEMINI_API_KEY` | API and worker | required (or validated below) | (secret: never documented) |  |
| `OLLAMA_API_KEY` | API and worker | required (or validated below) | (secret: never documented) |  |
| `GROQ_API_KEY` | API and worker | required (or validated below) | (secret: never documented) |  |
| `YEPAPI_API_KEY` | API and worker | required (or validated below) | (secret: never documented) |  |
| `OPENROUTER_API_KEY` | API and worker | required (or validated below) | (secret: never documented) |  |
| `LLM_PROVIDER` | API and worker | required (or validated below) |  |  |
| `PORT` | API only | default | `4000` |  |
| `ALLOWED_PREVIEW_ORIGINS` | API only | default | `""` |  |
| `DATABASE_URL` | API only | required (or validated below) | (secret: never documented) |  |
| `DATABASE_POOL_MAX` | API only | default | `10` |  |
| `SUPABASE_URL` | API only | required (or validated below) |  |  |
| `JWT_ISSUER` | API only | required (or validated below) |  |  |
| `JWT_AUDIENCE` | API only | default | `"authenticated"` |  |
| `JWKS_URI` | API only | required (or validated below) |  |  |
| `STAFF_JWT_SECRET` | API only | required (or validated below) | (secret: never documented) |  |
| `DATA_ENCRYPTION_KEY` | API only | required (or validated below) | (secret: never documented) |  |
| `RATE_LIMIT_WINDOW_MS` | API only | default | `60_000` |  |
| `RATE_LIMIT_MAX_REQUESTS` | API only | default | `120` |  |
| `RATE_LIMIT_STORE` | API only | optional |  | Where counters live: PostgreSQL (shared by every API process); "memory" for development only. Upstash was removed (audit SEC-06, ARCH-03). |
| `TRUSTED_PROXIES` | API only | default | `""` | Proxies whose X-Forwarded-For the API believes (audit SEC-05): comma-separated IPs/CIDRs, or "loopback". Empty (default, development): the client address is the connecting socket and forwarded header… |
| `IDEMPOTENCY_TTL_HOURS` | API only | default | `24` |  |
| `SUPABASE_SERVICE_ROLE_KEY` | API only | optional | (secret: never documented) | Supabase Auth admin access (service key): the trusted record of a user's confirmed email (audit SEC-03), used to accept invitations. Required in production; without it invitations cannot be accepted… |
| `CRON_SECRET` | API only | optional | (secret: never documented) | Daily maintenance without a worker host (audit 2026-11-17): Vercel Cron calls GET /v1/internal/cron/daily with "Authorization: Bearer <CRON_SECRET>". Unset: the route does not exist. |
| `GMAIL_PUSH_AUDIENCE` | API only | optional |  | Instant Approach replies (owner, 8 Dec): Gmail users.watch() → Google Cloud Pub/Sub → POST /webhooks/gmail. The push route exists only with both GMAIL_PUSH_* values (the push subscription's audience… |
| `GMAIL_PUSH_SERVICE_ACCOUNT` | API only | optional |  |  |
| `GMAIL_PUBSUB_TOPIC` | API only | optional |  |  |
| `GMAIL_OAUTH_CLIENT_ID` | API only | optional |  |  |
| `GMAIL_OAUTH_CLIENT_SECRET` | API only | optional | (secret: never documented) |  |
| `GMAIL_OAUTH_REFRESH_TOKEN` | API only | optional | (secret: never documented) |  |
| `VERCEL_ENV` | API only | optional |  | Set by Vercel itself ("production" on the live deployment). Without Paddle there, payments stay closed (audit). |
| `OUTREACH_EMAIL_MODE` | API only | default | `"off"` | Outreach email (owner decision 2026-10-16): off by default. "test" records sends through a mock provider and delivers nothing (never in production). "resend" sends for real and needs every key below… |
| `OUTREACH_EMAIL_FROM` | API only | optional |  |  |
| `RESEND_API_KEY` | API only | optional | (secret: never documented) |  |
| `NOTIFY_EMAIL_MODE` | API only | default | `"off"` | Customer notification emails sent by the API (0100: support replies, resolved requests, credits, trial, payments, finished live searches). Off: the notifications still appear in the bell. "test" send… |
| `SMTP_HOST` | API only | default | `"smtp.gmail.com"` | NOTIFY_EMAIL_MODE=smtp (owner, 1 Dec): send through a mailbox, e.g. Gmail with an app password. The password is a secret. |
| `SMTP_PORT` | API only | default | `465` |  |
| `SMTP_USER` | API only | optional |  |  |
| `SMTP_PASS` | API only | optional | (secret: never documented) |  |
| `NOTIFY_EMAIL_FROM` | API only | optional |  |  |
| `NOTIFY_EMAIL_REPLY_TO` | API only | optional |  | Where replies to customer and staff emails go (owner, 8 Dec), e.g. saad@mushiniq.com; unset = the sender. |
| `NOTIFY_EMAIL_FROM_STAFF` | API only | optional |  | Senders by audience (owner, 8 Dec), e.g. "MUSHIN Alerts <alerts@mail.mushiniq.com>" for staff alerts and "MUSHIN Outreach <outreach@mail.mushiniq.com>" for creators; unset = NOTIFY_EMAIL_FROM. |
| `NOTIFY_EMAIL_FROM_CREATORS` | API only | optional |  |  |
| `APPROACH_TEST_RECIPIENT` | API only | optional |  | Testing (owner, 9 Dec): every email meant for a creator goes to this address instead. Unset = the creator. |
| `AI_REVIEW_ENABLED` | API only | default | `"false"` | AI review (CP-3, 25 Dec): advisory Hugging Face second opinion for staff queues. Off by default; it runs only with AI_REVIEW_ENABLED=true, a token, a model and a daily call cap above 0 (each a delibe… |
| `CREATOR_CLAIM_LINKS` | API only | default | `"off"` | Creator portal (Stage 2, CP-4). Each is off until the founder approves it: CREATOR_CLAIM_LINKS adds a "claim your profile" link to the first Approach email; CREATOR_BIO_FETCH lets claim checks read p… |
| `CREATOR_BIO_FETCH` | API only | default | `"off"` |  |
| `YOUTUBE_OAUTH_CLIENT_ID` | API only | optional |  | Tier 2 Google sign-in for YouTube claims (scope youtube.readonly). Works only with both values and YOUTUBE_API_CALLS=on. |
| `YOUTUBE_OAUTH_CLIENT_SECRET` | API only | optional | (secret: never documented) |  |
| `HF_TOKEN` | API only | optional | (secret: never documented) |  |
| `AI_REVIEW_MODEL` | API only | optional |  |  |
| `AI_REVIEW_MODEL_REVISION` | API only | optional |  |  |
| `AI_REVIEW_TASKS` | API only | default | `""` |  |
| `AI_REVIEW_DAILY_CALLS` | API only | default | `0` |  |
| `AI_REVIEW_MIN_CONFIDENCE` | API only | default | `0.6` |  |
| `APPROACH_MAILBOX_USER` | API only | optional |  | Approach replies (owner, 9 Dec): emails to creators go out through Resend, and creators reply to this Gmail inbox (an app password; the password is a secret), which MUSHIN reads to show replies in th… |
| `APPROACH_MAILBOX_PASS` | API only | optional | (secret: never documented) |  |
| `APPROACH_IMAP_HOST` | API only | default | `"imap.gmail.com"` |  |
| `RESEND_WEBHOOK_SECRET` | API only | optional | (secret: never documented) |  |
| `OUTREACH_EMAIL_SENDS_AUTHORIZED` | API only | default | `"no"` |  |
| `OUTREACH_POSTAL_ADDRESS` | API only | optional |  | The sender's postal address shown in every outreach email footer (commercial email rules require a physical address of the sender). Required for real sends; test mode shows that it is missing. |
| `ALERT_WEBHOOK_URL` | API only | optional |  | Where alerts go (audit OPS-03): an incoming-webhook URL of the team's chat (Slack- and Discord-compatible JSON). Unset: alerts are only logged (development). Required in production, over HTTPS. The U… |
| `DATABASE_URL` | Worker only | required (or validated below) | (secret: never documented) |  |
| `APPROACH_MAILBOX_USER` | Worker only | optional |  | The worker reads creator replies every minute (owner, 10 Dec): the same mailbox settings as the API. |
| `APPROACH_MAILBOX_PASS` | Worker only | optional | (secret: never documented) |  |
| `APPROACH_IMAP_HOST` | Worker only | default | `"imap.gmail.com"` |  |
| `DIRECT_URL` | Worker only | required (or validated below) | (secret: never documented) |  |
| `DATA_ENCRYPTION_KEY` | Worker only | required (or validated below) | (secret: never documented) |  |
| `APIFY_TOKEN` | Worker only | optional | (secret: never documented) |  |
| `APIFY_TOKEN_2` | Worker only | optional | (secret: never documented) | More Apify accounts (owner, 17 Nov): a new run moves to the next account once one has used its monthly allowance. |
| `APIFY_TOKEN_3` | Worker only | optional | (secret: never documented) |  |
| `APIFY_INSTAGRAM_ACTOR_ID` | Worker only | default | `"apify/instagram-profile-scraper"` |  |
| `APIFY_INSTAGRAM_BUILD` | Worker only | optional |  |  |
| `APIFY_TIKTOK_ACTOR_ID` | Worker only | default | `"clockworks/tiktok-profile-scraper"` |  |
| `APIFY_TIKTOK_BUILD` | Worker only | optional |  |  |
| `APIFY_INSTAGRAM_POST_ACTOR_ID` | Worker only | default | `"apify/instagram-scraper"` | Instagram post/reel → author for live discovery; set to "off" to disable. Pinned build reviewed 2026-10-13. |
| `APIFY_INSTAGRAM_POST_BUILD` | Worker only | optional |  |  |
| `LIVE_CONTENT_RESOLUTION_MAX` | Worker only | default | `0` | Off by default until the post actor's terms and permitted use are reviewed (2026-10-13); 10 was the tested setting. |
| `LIVE_YOUTUBE_SEARCH` | Worker only | default | `"video"` | One YouTube Data API video search per live run with YouTube in scope (101 quota units, $0); "off" disables it. |
| `LIVE_EXTRACTION_MULTIPLIER_INSTAGRAM` | Worker only | default | `2` | Fill-to-size, per platform: fetch up to this multiple of the run size while it is not filled. The customer charge is unchanged (only delivered new creators, never above the quote); provider cost rise… |
| `LIVE_EXTRACTION_MULTIPLIER_YOUTUBE` | Worker only | default | `3` |  |
| `LIVE_EXTRACTION_MULTIPLIER_TIKTOK` | Worker only | default | `1` |  |
| `LIVE_PROFILE_CONCURRENCY` | Worker only | default | `3` | Profiles a live run processes at the same time (the AI assessment dominates; measured ~6 s per profile). |
| `LIVE_REVENUE_PER_CREDIT_USD` | Worker only | default | `0.002029` | Per-job cost cap, checked before every extraction batch: a run's provider cost may not pass quoted max credits × revenue per credit ÷ the cost-to-price ratio (owner rule: price at least 3× cost). Rev… |
| `LIVE_COST_TO_PRICE_RATIO` | Worker only | default | `3` |  |
| `LIVE_PROFILE_USD_INSTAGRAM` | Worker only | default | `0.0026` |  |
| `LIVE_PROFILE_USD_TIKTOK` | Worker only | default | `0.011` |  |
| `LIVE_PROFILE_USD_YOUTUBE` | Worker only | default | `0` |  |
| `LIVE_JOB_DEADLINE_MINUTES` | Worker only | default | `20` | Per-job deadline (LIVE-004), minutes from job creation, checked before each extraction batch. Kept below the stuck-job sweep (stuck_job_minutes, default 30), which fails and refunds the whole run. Me… |
| `APIFY_MONTHLY_BUDGET_USD` | Worker only | default | `5` |  |
| `YOUTUBE_API_KEY` | Worker only | optional | (secret: never documented) |  |
| `SERPER_API_KEY` | Worker only | optional | (secret: never documented) |  |
| `SERPER_MONTHLY_SEARCH_LIMIT` | Worker only | default | `2500` |  |
| `SUPABASE_URL` | Worker only | optional |  |  |
| `SUPABASE_SERVICE_ROLE_KEY` | Worker only | optional | (secret: never documented) |  |
| `NOTIFY_EMAIL_MODE` | Worker only | default | `"off"` | Customer notification emails (trial, credits, payment, live search). Off: only logged. "test" sends nothing. |
| `SMTP_HOST` | Worker only | default | `"smtp.gmail.com"` | NOTIFY_EMAIL_MODE=smtp (owner, 1 Dec): send through a mailbox, e.g. Gmail with an app password. The password is a secret. |
| `SMTP_PORT` | Worker only | default | `465` |  |
| `SMTP_USER` | Worker only | optional |  |  |
| `SMTP_PASS` | Worker only | optional | (secret: never documented) |  |
| `NOTIFY_EMAIL_FROM` | Worker only | optional |  |  |
| `NOTIFY_EMAIL_REPLY_TO` | Worker only | optional |  | Where replies to customer and staff emails go (owner, 8 Dec), e.g. saad@mushiniq.com; unset = the sender. |
| `RESEND_API_KEY` | Worker only | optional | (secret: never documented) |  |
