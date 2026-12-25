#!/usr/bin/env bash
# Builds the E2E template database from the repository alone (audit OPS-02): every migration, then the synthetic
# creator catalogue. No developer data and no provider data. Usage: PG_BIN=... build-template.sh
# Both harnesses (customer and staff) clone it before each run. Rebuild after adding a migration.
set -u
H="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$H/../.." && pwd)"
B="${PG_BIN:?set PG_BIN}"
DB=mushin_e2e_synthetic_template
# The cluster port (default: the shared local cluster); E2E_PG_PORT=54331 builds it on a disposable cluster instead.
P="${E2E_PG_PORT:-54330}"
"$B/psql" -h localhost -p "$P" -U postgres -d postgres -qAtc "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$DB'" > /dev/null
"$B/dropdb" -h localhost -p "$P" -U postgres --if-exists "$DB" && "$B/createdb" -h localhost -p "$P" -U postgres "$DB" || exit 1
cd "$REPO" && source scripts/e2e-customer/env.sh
export DATABASE_URL="postgres://postgres@localhost:$P/$DB" DIRECT_URL="postgres://postgres@localhost:$P/$DB"
node --import tsx packages/db/src/migrate-cli.ts | tail -1 || exit 1
node --import tsx "$H/seed-fixtures.ts" || exit 1
# Fixture, like the integration tests' global setup: the journeys count credits from a 200-credit trial (one quote must
# exceed the balance). The shipped allowance is 2,500 (migration 0050, asserted in trial-allowance.test.ts).
"$B/psql" -h localhost -p "$P" -U postgres -d "$DB" -qAtc "update platform.billing_settings set trial_credits = 200" > /dev/null || exit 1
