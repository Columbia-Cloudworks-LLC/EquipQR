# Cloud agent ephemeral Supabase stack

> Per-session hosted Supabase Database Branch + cloud-safe Quick Login for Cursor
> Cloud Agents ([issue #1249](https://github.com/Columbia-Cloudworks-LLC/EquipQR/issues/1249)).
>
> "Stack" here means the ephemeral Supabase runtime, not a stacked pull request. A PR stack is a chain of branches and pull requests: [stacked-pull-requests.md](../concepts/stacked-pull-requests.md).

## Decision

Each surface uses the following backend:

| Surface | Backend |
|---------|---------|
| **Cursor Cloud Agent (Linux VM)** | Ephemeral hosted Supabase **branch** + Vite on `:8080` |
| **Windows maintainer machine** | Full local Docker stack (`dev-start.bat` / `bash dev/linux/dev.sh start`) |
| **PR `supabase/**` validation** | Existing GitHub Integration branching (dataless; see [supabase-branching.md](../../operations/concepts/supabase-branching.md)) |

Cloud agents **do not** run `npx supabase start` in Docker. Cursor Cloud VMs have broken Docker bridge ICC; that path is abandoned.

## What the scripts do

The scripts perform the following work:

1. `dev/cloud-agent-ephemeral-stack.sh`
   - Requires `SUPABASE_ACCESS_TOKEN` from the agent environment
   - Deletes stale `agent-*` branches older than TTL (default **4 hours**; invalid TTL fails closed)

   - Creates `agent-<session>` via **Management API** with `git_branch=preview` (required so migrations deploy; CLI-only creates often hit `MIGRATIONS_FAILED`)
   - Polls until `FUNCTIONS_DEPLOYED`
   - Fetches branch anon + service_role keys (`supabase branches get -o json`)
   - Seeds Quick Login personas via Auth Admin API (`dev/cloud-agent/seed-quick-login.mjs`)
   - Rewrites `.env` `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` (backup under `tmp/cloud-agent/`)
   - Starts Vite (`npm run dev`) unless `--skip-vite`
2. `dev/cloud-agent-ephemeral-teardown.sh`
   - Deletes the session branch
   - Restores `.env` from the pre-ephemeral backup

## Environment setup

Setup scripts:

- Setup: `bash dev/cloud-agent-frontend-setup.sh` (Node 24, `.env`, `npm ci`)
- Start: `bash dev/cloud-agent-ephemeral-stack.sh`

Cloud Agent secrets must include at least:

- `SUPABASE_ACCESS_TOKEN`

## Quick Login contract

Same emails/password contract as local Dev Quick Login (`DevQuickLogin.tsx` / local seeds). Auth users are created with the **Auth Admin API** (hosted-safe). Direct `auth.users` SQL inserts are never used against hosted projects.

Password: set `CLOUD_AGENT_QUICK_LOGIN_PASSWORD` or `VITE_DEV_TEST_PASSWORD`, or ensure `.env` has `VITE_DEV_TEST_PASSWORD` or `DEV_LOGIN_PASSWORD` (set it in the agent platform's secrets). The stack does **not** write the password into app `.env` or any sidecar file — it keeps the value in process environment only (`export VITE_DEV_TEST_PASSWORD`). For `--skip-vite`, re-export the same env var before `npm run dev`. No hardcoded password fallback. The branch `service_role` key is fetched and used only inside Node (never assigned to a bash variable or printed).

Primary smoke persona: `owner@apex.test` — org upgraded with one team + `CAT 320 Excavator`.

**Safety rails:** seed and env rewrite refuse parent project ref `ymxkzronkhwxzcdcbnwq` and custom domain `supabase.equipqr.app`. Teardown only deletes `agent-*` branches whose live metadata matches the session state file.

## Manual commands

```bash
# Create branch, seed, rewrite .env, start Vite
bash dev/cloud-agent-ephemeral-stack.sh

# Create/seed only (no Vite)
bash dev/cloud-agent-ephemeral-stack.sh --skip-vite

# Playwright smoke (after Vite is up)
CLOUD_AGENT_E2E=1 npx playwright test e2e/cloud-agent/quick-login-smoke.spec.ts

# Tear down branch + restore .env
bash dev/cloud-agent-ephemeral-teardown.sh
```

Session metadata: `tmp/cloud-agent/ephemeral-stack.json` (gitignored under `tmp/`).

## Cost guardrails

The following guardrails limit the cost of session branches:

- Branching compute is **outside** the organization Spend Cap (~$0.01344/hr per branch).
- Default TTL cleanup + explicit teardown keep orphans under the **50-branch** cap.
- Glance weekly: Dashboard → Settings → Billing → Usage → **Branching**.
- Creation always sets `with_data: false` (never clone production rows).
- Override git association with `CLOUD_AGENT_GIT_BRANCH` (default `preview`) if needed.

## Non-goals

The ephemeral stack does not cover the following goals:

- Google Workspace / QuickBooks OAuth parity on branch URLs (Windows local stack)
- Full local `supabase/seeds/**` volume data
- Replacing PR schema-validation branching
- Repairing Docker ICC on cloud VMs
