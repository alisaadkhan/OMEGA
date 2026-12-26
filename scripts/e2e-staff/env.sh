# Staff and team E2E (worktree MUSHIN-team): its own database, ports and sign-in stub, so it never shares state with
# the customer harness (scripts/e2e-customer: mushin_e2e, :4000/:4999/:5173).
export DATABASE_URL=postgres://postgres@localhost:${E2E_PG_PORT:-54330}/mushin_e2e_team
export DIRECT_URL=postgres://postgres@localhost:${E2E_PG_PORT:-54330}/mushin_e2e_team
export DATABASE_SSL_CA_FILE=
export NODE_ENV=development
export PORT=4100
# The staff console (and so WebAuthn's origin) is served by this harness's Vite on :5174.
export APP_URL=http://localhost:5174
export JWKS_URI=http://localhost:4998/jwks.json
export JWT_ISSUER=http://localhost:4998/auth/v1
export JWT_AUDIENCE=authenticated
# No metered providers: Apify, Serper and both LLMs blank; audience estimates off.
export APIFY_TOKEN=
export SERPER_API_KEY=
export GROQ_API_KEY=
# The AI chain also reads GROQ_API_KEY_1.._5 and OpenRouter (2026-11-15): blank them too, so no test calls a real model.
export GROQ_API_KEY_1= GROQ_API_KEY_2= GROQ_API_KEY_3= GROQ_API_KEY_4= GROQ_API_KEY_5=
export OPENROUTER_API_KEY=
export OLLAMA_API_KEY=
export GEMINI_API_KEY=
export AUDIENCE_SOURCES=
export MEILISEARCH_INDEX_PREFIX=team_
export RATE_LIMIT_MAX_REQUESTS=2000
export RATE_LIMIT_STORE=memory
# Fixed, non-secret values so a run never depends on a developer's .env (audit OPS-02).
export SUPABASE_URL=http://localhost:4998
# A fixed test key (Stage 2): without it the API would take SUPABASE_SERVICE_ROLE_KEY from .env and send it to this stub.
export SUPABASE_SERVICE_ROLE_KEY=e2e-service-key-not-a-secret
export DATA_ENCRYPTION_KEY="$(node -p 'Buffer.from("mushin-e2e-fixed-key-not-secret!").toString("base64")')" # 32 bytes, readable on purpose
export STAFF_JWT_SECRET=e2e-staff-jwt-secret-fixed-value-not-a-secret
export MOCK_PADDLE_WEBHOOK_SECRET=e2e-mock-paddle-webhook-secret-not-a-secret
export PADDLE_API_KEY=
export PADDLE_CLIENT_TOKEN=
export PADDLE_WEBHOOK_SECRET=
export ALERT_WEBHOOK_URL=
# Test harness only: workspaces get the trial at first sign-in so journeys have credits. Production default is
# TRIAL_ACTIVATION=approval (staff approve each trial); that path is covered by trials.int.test.ts and the trial checks.
export TRIAL_ACTIVATION=automatic
# Safety pins matching the customer harness (overnight 25 Dec): run.sh also loads .env, so every sender, mailbox and
# metered API a developer's .env may hold is pinned or blanked here (blank = unset). Nothing is delivered or read.
export OUTREACH_EMAIL_MODE=test
export NOTIFY_EMAIL_MODE=test
export APPROACH_MAILBOX_USER= APPROACH_MAILBOX_PASS= SMTP_USER= SMTP_PASS= RESEND_API_KEY= RESEND_WEBHOOK_SECRET=
export YOUTUBE_API_CALLS=off
export YOUTUBE_API_KEY=
export CATALOG_SEARCH_BACKEND=${E2E_SEARCH_BACKEND:-postgres}
if [ "$CATALOG_SEARCH_BACKEND" = "postgres" ] && [ -z "${E2E_KEEP_MEILI:-}" ]; then export MEILISEARCH_HOST=; fi
