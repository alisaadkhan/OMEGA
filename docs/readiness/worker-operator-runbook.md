# Worker operator runbook

The MUSHIN worker is a long-running process. It keeps a PostgreSQL session open for pg-boss, runs scheduled jobs, and
handles queues that a Vercel function cannot keep alive. The worker image and build instructions are in
`Dockerfile.worker`; host and environment requirements are in `worker-hosting.md`.

## Safe local run

Use the local catalogue on port 54330. Start all registered queues and schedules with
`node --import tsx scripts/catalog/run-local-worker.mjs` from the repository root and stop it with Ctrl+C when finished.
The launcher reads the operator-managed `.env` to retain the local encryption key, overrides both database URLs to
`mushin_catalog_v4`, and removes YouTube, paid provider, hosted storage, payment, search, mailbox, and outbound-email
credentials before loading the worker.

Check the worker heartbeat in the staff console and stop the process after the local task. Do not run it against the
production database as a local development worker.

## Always-on host

Build with `docker build -f Dockerfile.worker -t mushin-worker .` and run one persistent worker container using a host
that supports background processes and outbound PostgreSQL connections. Vercel is not suitable for this process.
The existing Azure staging script can check or deploy the prepared Container App, but deployment requires a host choice,
owner-held credentials, and a cost decision. This runbook does not provision or start hosted infrastructure.

Before enabling it, use a dedicated worker environment with the same database and encryption settings as the API, and
keep all provider integrations disabled until individually authorized. The worker reports its heartbeat each minute;
the staff console's worker alert is the operational liveness check. Stop the hosted process when the service is not
needed so it does not accrue continuous runtime charges.
