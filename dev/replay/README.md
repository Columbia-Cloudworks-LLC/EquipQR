# Preview replay checks

These tests use a disposable local Supabase instance on ports 58620–58622.
Run from the repository root in Ubuntu with Docker, Node, Deno, and the locked
npm dependencies installed. Leave the shared preview and production databases
out of this test. The tests create synthetic users and records, and deliberately
hold a table lock to exercise the ownership race.

## Set up once

```bash
mkdir -p .audit/replay/supabase
cp dev/replay/config.toml .audit/replay/supabase/config.toml
ln -s "$PWD/supabase/migrations" .audit/replay/supabase/migrations
ln -s "$PWD/supabase/tests" .audit/replay/supabase/tests
ln -s "$PWD/supabase/seeds" .audit/replay/supabase/seeds
node_modules/.bin/supabase start --workdir .audit/replay -x imgproxy,postgres-meta,logflare,vector,supavisor
```

## Run on a fresh disposable database

```bash
node_modules/.bin/supabase test db --workdir .audit/replay
node dev/replay/database.mjs
node dev/replay/client.mjs
node dev/replay/run-edge.mjs
```

Run pgTAP first. Some existing tests count the full contents of fixture tables.
The mock GitHub provider restarts issue numbering at 1 on each run. Before
repeating, verify the disposable project ID in the copied config and reset
**only** that local instance.

```bash
grep -qx 'project_id="eqr-replay-99bd8a95"' .audit/replay/supabase/config.toml &&
  node_modules/.bin/supabase db reset --local --workdir .audit/replay
```

The database script opens separate PostgreSQL sessions. The client script
bundles the actual services and mutation functions with UI and authentication
stubs, then calls local PostgREST. The Edge script runs real handlers with local
database access, a stubbed authenticated user and simulated GitHub, QuickBooks
and Web Push responses. Its network permission is limited to the local gateway.

## Delivery semantics

Keep one request ID per intentional operation through retries. A different
intent, including a second identical charge, needs a different ID. Conflicting
or stale requests may receive a conflict response. Keep the receipts and
retired charge IDs for as long as the corresponding requests can be replayed.

When a provider cannot confirm delivery, a durable claim blocks another send.
Inspect the provider and the stored receipt before deciding how to reconcile
an interrupted call. For GitHub, the issue body contains the original ticket
request ID. A recorded claim alone does not establish that delivery succeeded.
