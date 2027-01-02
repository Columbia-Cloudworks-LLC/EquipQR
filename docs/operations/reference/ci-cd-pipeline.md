# CI/CD pipeline documentation

This document provides a comprehensive overview of EquipQR's entire CI/CD pipeline, including GitHub Actions workflows, external services (Vercel, Supabase), and their interactions.

## Pipeline overview

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                           EquipQR CI/CD Pipeline                            │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  ┌─────────┐    ┌────────────────────────────────────────────────────────┐ │
│  │  Push   │───▶│                  GitHub Actions                        │ │
│  │ to Git  │    │  ┌─────────────┐  ┌──────────┐  ┌───────────────────┐  │ │
│  └─────────┘    │  │ CI Workflow │  │ Deploy   │  │ Release metadata │  │ │
│                 │  │ (parallel)  │  │ Workflow │  │ (preview|main)   │  │ │
│                 │  └─────────────┘  └──────────┘  └───────────────────┘  │ │
│                 └────────────────────────────────────────────────────────┘ │
│                                       │                                     │
│                                       ▼                                     │
│  ┌─────────────────────────────────────────────────────────────────────────┐│
│  │                         External Services                               ││
│  │  ┌──────────────────┐    ┌─────────────────────────────────────────┐   ││
│  │  │     Vercel       │    │   preview.equipqr.app ← git preview   │   ││
│  │  │ (auto-deploys)   │    │   (normal Preview deploys on merge)   │   ││
│  │  └──────────────────┘    └─────────────────────────────────────────┘   ││
│  │           │                                                              ││
│  │           ▼                                                              ││
│  │  ┌──────────────────┐    ┌─────────────────────────────────────────┐   ││
│  │  │   Live Site      │    │   Production Supabase                   │   ││
│  │  │ equipqr.app or   │    │   Persistent preview branch             │   ││
│  │  │ preview.equipqr  │    │   Ephemeral PR branches                 │   ││
│  │  └──────────────────┘    └─────────────────────────────────────────┘   ││
│  └─────────────────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────────────────┘
```

## Environments

The pipeline deploys to the following environments:

| Environment | Git trigger | Frontend URL | Supabase API |
|-------------|-------------|--------------|--------------|
| **Production** | Push to `main` (auto-promote via Production Release Readiness) | `<https://equipqr.app>` | `https://supabase.equipqr.app` (`ymxkzronkhwxzcdcbnwq`) |
| **Integration preview** | Merge or push to `preview` | `https://preview.equipqr.app` | Persistent preview branch with isolated Auth and test data |
| **PR preview** | Work branch or pull request | Commit-specific `*.vercel.app` | Check the build configuration. Supabase also creates a temporary validation branch for changes under `supabase/**`. |

> **Train (#1282):** feat → preview → main. Authoritative loop: **`docs/operations/concepts/git-and-deploy.md`**. A stacked pull request is a chain of work branches (bottom PR base `preview`, each next base is the parent branch), and each branch still gets its own PR Preview. A stack is not one multi-commit PR and not the `preview` → `main` promote. See **`docs/engineering/concepts/stacked-pull-requests.md`**. Retired: `preview-domain-alias.yml`, Vercel custom **`staging`**, persistent Supabase **`olsdirkvvfegvclbpgrg`**. History: `docs/archive/preview-architecture-migration.md`.
>
> [Verify the deployed client](../concepts/preview-persistent-branch.md#verify-the-deployed-client) before using seeded accounts on stable preview.

## GitHub Actions workflows

### 1. Continuous integration (`ci.yml`)

**Trigger:** Push or PR to `main` or `preview`

**Purpose:** Validate code quality, run tests, and ensure build works

**Jobs (run in parallel where possible):**

| Job | Runner | Purpose |
|-----|--------|---------|
| `lint-and-typecheck` | Linux | ESLint and TypeScript checks |
| `test` | Linux | Eight Vitest shards with two isolated file workers each |
| `coverage-merge` | GitHub-hosted | Merge all eight reports and enforce coverage thresholds |
| `security` | GitHub-hosted | npm audit and CodeQL security scan |
| `build` | Linux | Build the app and check routing, scripts and bundle sizes |
| `quality-gates` | Linux | Require lint, edge and script tests, merged coverage, security and build checks to pass |
| `report-coverage` | GitHub-hosted | Post coverage report to PRs |
| `preview-release-metadata` | CI | PRs into **`preview`**: Unreleased-only; forbid package version bump |
| `release-metadata` | CI | PRs into **`main`**: empty Unreleased + semver bump when release-relevant |

The build runs alongside lint and tests and checks the files it uploads.
The total limit is 13 MiB. Each JavaScript bundle must fit within 500 KiB after gzip compression.

The first shard publishes the Istanbul packages from its locked installation.
The merge job downloads those packages and all eight coverage reports.
Minimum coverage is 47% for branches, 50% for functions, 55% for lines and 54% for statements.

#### Test distribution

Each shard uses the same list of files and duration estimates from
`dev/vitest-perf/shard-durations.json`. The scheduler assigns the most expensive files
first to the shard with the least estimated work. Every file includes a setup
estimate for its test environment. New files run even when they have no recorded duration.

The initial estimates come from [preview run 52576700087](https://github.com/Columbia-Cloudworks-LLC/EquipQR/actions/runs/52576700087).
If shard times drift apart, refresh the estimates from one successful run with all eight artifacts.
Use the Actions run ID for `RUN_ID`. Review the resulting change before committing it.

```bash
results=$(mktemp -d)
gh run download "$RUN_ID" -p 'vitest-results-shard-*' --dir "$results"
node dev/vitest-perf/report-vitest-durations.mjs --top-files=100 "$results"
jq -S '.topFiles | map(select(.ms >= 1000) | {key:.file, value:.ms}) | from_entries' \
  tmp/vitest-perf/latest-report.json > dev/vitest-perf/shard-durations.json
```

### 2. Deploy workflow (`deploy.yml`)

**Trigger:** Push to `main`

**Purpose:** Notification workflow for Vercel production deployments

> **Note:** Actual deployment is handled by Vercel's GitHub integration, not this workflow. Merges to git **`preview`** update **`preview.equipqr.app`** via normal Vercel Preview deploys. Feature PRs get commit-specific Preview URLs.

### 3. Preview domain alias — REMOVED

**`preview-domain-alias.yml` is retired (#1282).** The workflow previously fast-forwarded git `preview` from `main` and fired a deploy hook. Do not reference the workflow as live. `preview.equipqr.app` tracks git **`preview`** through ordinary Vercel deploys on that branch.

### 4. Auto version tag (`version-tag.yml`)

**Trigger:** Push to `main` when `package.json` changes

**Purpose:** Automatically create git tags when version is bumped

**Process:**
1. Reads version from `package.json`
2. Validates semver format (x.y.z)
3. Creates annotated tag `vX.Y.Z` if it doesn't exist
4. Pushes tag to origin

### 5. Deployment status (`deployment-status.yml`)

**Trigger:** `deployment_status` events

**Purpose:** Log deployment success/failure from the **SPA** Vercel project (`equipqr` / `equipqr.app`). Events whose environment name contains `equipqr-docs` are ignored so the separate docs project (`equipqr.info`, main and preview deploys) does not fail preview PR checks.

### 6. Export database schema (`export-schema.yml`)

Pushes to `main` and `preview`, or manual dispatches, export read-only schema
and RLS reference files using `dev/export-schema-baseline.sh`. The historical
`PREVIEW_DATABASE_URL` secret points to production; testing from the preview
branch still reads that database's catalog and does not mutate the database.

The pinned Supabase CLI dumps the schema. PostgreSQL `psql` queries the RLS
catalog in read-only mode with `ON_ERROR_STOP`; Python 3 formats the inventory.
Both files are prepared in temporary storage, so failed queries leave existing
references intact. `SCHEMA_EXPORT_OUTPUT_DIR` can direct local test output to a
temporary directory. Prerequisites: Supabase CLI, Docker, psql, Python 3.

Each successful run uploads a `schema-reference` artifact for seven days.
All branches use artifact-only output: the workflow never pushes generated
files directly to protected branches. To refresh the checked-in references,
download the artifact and submit the files through a normal PR. To verify a fix
after merging to preview, inspect the preview-triggered run and its artifact.

### Vercel

**Integration Type:** GitHub App (automatic)

**Configuration File:** `vercel.json`

**How it works:**
1. Vercel GitHub App is installed on the repository
2. On every push, Vercel automatically:
   - Builds the application (`npm run build`)
   - Deploys to a unique per-commit URL
   - Assigns domain aliases based on branch

**Branch to Domain Mapping:**

| Git context | Vercel target | Stable alias |
|-------------|---------------|--------------|
| `main` | Production | `equipqr.app` (auto-promote after release readiness) |
| `preview` (integration train) | Preview | `preview.equipqr.app` (branch-bound; normal deploys on push/merge) |
| PR / other non-`main` push | Preview | Per-deployment URL only |

**Key Settings (`vercel.json`):**
- SPA routing (all routes → `/index.html`)
- Security headers (HSTS, X-Frame-Options, and so on)
- Asset caching (1 year for `/assets/*`)
- Auto-deploy on git push: **`main`** (production build) and **`preview`** (integration → `preview.equipqr.app`). Feature-branch PRs also receive per-PR Preview URLs via the GitHub integration.

**Preview hostname:** `preview.equipqr.app` is attached to the standard **Preview** environment (not the retired custom **`staging`** environment).

**Environment Variables (Vercel Dashboard):**
- `VITE_SUPABASE_URL` - Supabase project URL
- `VITE_SUPABASE_ANON_KEY` - Supabase anonymous key
- `VITE_APP_VERSION` - Set automatically during build

#### Public documentation site (`equipqr.info`)

Technical documentation is deployed as a **second Vercel project** (same GitHub repo, different **Root Directory**), so `equipqr.app` stays the product SPA and `equipqr.info` serves static docs:

| Item | Value |
|------|--------|
| Repository | `Columbia-Cloudworks-LLC/EquipQR` |
| Vercel project | `equipqr-docs` (`prj_6QicTVywixyyAYc7sxCRDLnqwbM9`) |
| Root Directory | `docs` |
| Install Command | `npm ci` |
| Build Command | `npm run docs:build` |
| Output Directory | `.vitepress/dist` |
| Config | [`docs/vercel.json`](../../vercel.json) |
| Production hostname | `https://equipqr.info` (apex). `www.equipqr.info` should redirect to apex. |

**Deployment cadence:** Git-connected Production builds run when **`main`** receives commits that touch **`docs/`** (scoped Root Directory). Vercel builds `preview` at `help-preview.equipqr.app`. The `ignoreCommand` in [`docs/vercel.json`](../../vercel.json) skips other branches. App-only merges do **not** redeploy the docs bundle unless `docs/` changes — intentional for static documentation.

**Setup (dashboard):** Vercel → **Add New Project** → import the repo → set **Root Directory** to `docs` → confirm build settings above → deploy. Then attach **`equipqr.info`** and **`www.equipqr.info`** to this docs project (move from the app project if they were previously assigned there), and configure **`www` → apex** redirect. DNS must follow Vercel’s instructions at the domain registrar.

Local preview: from repo root, `npm run docs:dev` or `npm run docs:preview` after `npm run docs:build`.

---

### Supabase

**Configuration File:** `supabase/config.toml`

The production site uses the production project. Stable preview has a
[persistent Supabase branch](../concepts/preview-persistent-branch.md).
[Temporary PR branches](../concepts/supabase-branching.md) validate schema
and policy changes independently.

#### Auth site URL

Set the preview branch Auth site URL to `https://preview.equipqr.app`.
Keep the required preview redirect URLs on that branch. A preview redirect
failure does not require a change to production Auth.

---

## Deployment timeline

When you open or update a PR (Preview deployment):

| Time | Event |
|------|-------|
| 0:00 | Push to feature branch or PR synchronize |
| 0:01 | GitHub Actions CI starts |
| 0:01 | Vercel receives webhook, starts Preview build |
| ~2:00 | Vercel Preview deployment ready (commit-specific URL; `preview.equipqr.app` is **not** touched by PR builds) |
| ~3:00 | CI complete |

When you merge to git **`preview`**:

| Time | Event |
|------|-------|
| 0:00 | Push/merge to `preview` |
| 0:01 | CI on `preview` |
| 0:01 | Vercel Preview build for branch `preview` |
| ~2:00 | `preview.equipqr.app` points at the new Preview deployment |

When you merge a promote to **`main`**:

| Time | Event |
|------|-------|
| 0:00 | Push to `main` |
| 0:01 | CI + Production Release Readiness workflows |
| ~2:00 | Vercel Production build ready; Production Release Readiness promotes to `equipqr.app` |

---

## Runner configuration

The app lint, test and build jobs use GitHub-hosted Ubuntu 24.04 by default.
When the repository variable `USE_SELF_HOSTED` equals `true`, these jobs
require a runner with both the `self-hosted` and `Linux` labels.
Other jobs, including coverage merge and CodeQL, use GitHub-hosted Linux.

See [Linux CI runners](../how-to/deploy-equipqr.md#linux-ci-runners) for
setup and the supported arguments to `dev/ops/runner-type.sh`. The script
changes a repository variable, so use it only for an approved runner change.

---

## Secrets required

### GitHub environments

Use the [configuration inventory](./agent-secrets-and-access.md) for the
current variable and secret names. The deployment workflow reads
`SUPABASE_URL` and `SUPABASE_ANON_KEY` from the target environment's public
variables. The sync script adds the `VITE_` prefix for the browser build.

Keep management credentials such as `SUPABASE_ACCESS_TOKEN` in environment
secrets. The schema export workflow uses a separate database connection,
`PREVIEW_DATABASE_URL`. Its historical name does not identify the backend
of the deployed preview application.

### Vercel environment variables

The Vercel project reads the following environment variables:

| Variable | Purpose |
|----------|---------|
| `VITE_SUPABASE_URL` | Supabase project URL (per environment) |
| `VITE_SUPABASE_ANON_KEY` | Supabase anonymous key (per environment) |

---

## Troubleshooting

### OAuth redirects to wrong URL (preview)

**Symptom:** Google OAuth redirects to a per-commit Vercel URL instead of `preview.equipqr.app`

Confirm the latest Vercel deployment for git branch `preview` serves
`preview.equipqr.app`. [Check the deployed client](../concepts/preview-persistent-branch.md#verify-the-deployed-client)
against the approved preview backend. A build uses the URL available at build time.

Check the preview branch Auth site URL and allowed redirects for
`https://preview.equipqr.app/auth`. Verify the OAuth provider callback for
this environment before attempting an integration test.

### CI failing on self-hosted runner

Check the runner labels and the systemd service on the Linux host. Read
the service logs with `journalctl`. Confirm free disk space and compare
the Node.js version with `.node-version` before retrying the job.

### Version tag not created

**Check:**
1. The push was to `main` branch
2. `package.json` was modified in the commit
3. Version follows semver format (x.y.z)
4. Tag doesn't already exist

### Build succeeds but app shows old version

**Check:**
1. Vercel deployment completed (check Vercel dashboard)
2. Browser cache cleared
3. `VITE_APP_VERSION` was set during build (check CI logs)

---

## Related documentation

The following pages cover related topics:

- [Deployment Guide](../how-to/deploy-equipqr.md) - Detailed deployment and hosting information
- [Supabase Branch Secrets](../how-to/configure-supabase-branch-secrets.md) - Edge Function secrets per branch
- [Migrations Guide](../../engineering/how-to/write-database-migrations.md) - Database migration workflow
- [Local Supabase Development](../../engineering/how-to/develop-with-local-supabase.md) - Local development setup

---

## Pipeline files reference

The following files define the pipeline:

| File | Purpose |
|------|---------|
| `.github/workflows/ci.yml` | Continuous integration (lint, test, build, security) |
| `.github/workflows/deploy.yml` | Deployment notifications |
| `.github/workflows/preview-domain-alias.yml` | **REMOVED (#1282)** — do not restore; `preview.equipqr.app` tracks git `preview` via normal Vercel deploys |
| `.github/workflows/version-tag.yml` | Auto-create git tags on version bump |
| `.github/workflows/deployment-status.yml` | Log deployment status from Vercel |
| `.github/workflows/export-schema.yml` | Export database schema from production to `supabase/schema.sql` |
| `.github/runner-config.yml` | Runner type configuration |
| `vercel.json` | Vercel deployment configuration |
| `supabase/config.toml` | Supabase CLI configuration |
| `bash dev/ops/runner-type.sh` | Toggle self-hosted/GitHub-hosted runners |
| `dev/test-ci.mjs` | CI test runner with coverage validation |
