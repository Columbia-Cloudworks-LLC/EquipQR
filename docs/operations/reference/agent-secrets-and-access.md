# Agent secrets and access (EquipQR)

Operational reference for agents and headless automation. Columbia Cloudworks LLC / EquipQR.

**GitHub is the only source of EquipQR configuration.** There is no password-manager integration in this repository, its scripts, or CI:

- Secrets go in **GitHub Environment secrets**. Public values (anything baked into the browser bundle, URLs, IDs) go in **GitHub Environment variables**.
- Two environments exist: `preview` (branch `preview`) and `production` (branch `main`). The metadata-only inventory is `.github/configuration-inventory.yml`.
- Workflows are the only readers of GitHub secrets (GitHub never returns secret values to people or scripts). Vercel and Supabase receive values only through `dev/ci/sync-deploy-config.mjs`.

---

## How configuration reaches each surface

Configuration reaches each surface as follows:

| Surface | Source | Applied by |
|---|---|---|
| Vercel Preview env (`VITE_*`) | `preview` environment | `sync-deploy-config.yml` on every push to `preview` (redeploys `preview` when a value changed) |
| Vercel Production env (`VITE_*`) | `production` environment | `production-release-readiness.yml` before promote (promote rebuilds with Production env) |
| Supabase Edge secrets (production project) | `production` environment | `production-release-readiness.yml` before `supabase functions deploy` |
| Supabase Edge secrets (persistent preview branch) | `preview` environment | `sync-deploy-config.yml`, only when the `preview` variable `SYNC_PREVIEW_EDGE=true` (refuses the production project) |
| Local stack | Local Supabase + your own untracked values | `bash dev/linux/dev.sh start` writes `.env.local`; optional integration keys go in `.env` / `supabase/functions/.env` by hand |
| Agent platforms (Cursor, Codex, Copilot) | That platform's secret store | The platform injects env vars; repo scripts only read env |

The managed key lists live at the top of `dev/ci/sync-deploy-config.mjs`:

- `VERCEL_PUBLIC_KEYS`: the GitHub **variable** `NAME` is written to Vercel as `VITE_NAME`. Secrets are never used for `VITE_*`, because those values ship in the browser bundle. Names GitHub doesn't define are skipped, never deleted. For preview, an existing Vercel override scoped to the `preview` git branch is kept equal to the same value. A check run lists Vercel keys that GitHub doesn't manage.
- `EDGE_REQUIRED_KEYS` / `EDGE_OPTIONAL_KEYS`: Supabase Edge secrets. A missing required key fails the run before any write.
- `CLEAR_WHEN_UNSET_EDGE_KEYS` (`DFY_OPERATOR_USER_IDS`): access-granting keys. If GitHub no longer defines one, the sync deletes it from Supabase, so emptying the operator list in GitHub revokes operator access.
- `IMMUTABLE_EDGE_KEYS` (`TOKEN_ENCRYPTION_KEY`, `KDF_SALT`) must pass the same entropy rules as the Edge runtime (`supabase/functions/_shared/crypto.ts`), and are never overwritten once set, because changing them strands stored integration tokens. A mismatch fails the run.

Output lists key names and `MATCH` / `DRIFT` / `MISSING` only, never values.

See the [Supabase key inventory](./supabase-key-inventory.md) for callers, receiver checks and rollback paths.

## Adding or changing a value

To add or change a value, complete the following steps:

1. Set it in GitHub. Use a variable for public values (`gh variable set NAME --env preview --body VALUE`) and a secret for private ones (`gh secret set NAME --env production`, which reads the value from stdin).
2. If it's new, add the name to the matching list in `dev/ci/sync-deploy-config.mjs` and to `.github/configuration-inventory.yml`. A new **secret** also needs its own `SYNC_SECRET_<NAME>: ${{ secrets.<NAME> }}` line in the sync steps of `sync-deploy-config.yml` and `production-release-readiness.yml`. Workflows list each secret explicitly and never pass `toJSON(secrets)`. GitHub flags that pattern as potentially malicious and blocks the run, and it would hand the step every secret.
3. Apply it:
   - **Preview:** Actions → *Sync deployment configuration* → `environment=preview`, `mode=apply` (or push to `preview`).
   - **Production:** the next release to `main` applies it. To preview the effect first, run *Sync deployment configuration* with `environment=production`, `mode=check` from `main`, or *Production Release Readiness* in `dry-run` mode.

## Rotate-and-verify playbook (preview + production)

Never paste secret values into chat, commits, or PR bodies.

To rotate and verify a value, complete the following steps:

1. **Check:** run *Sync deployment configuration* in `mode=check` for the environment. The run must report no drift.
2. **Rotate** the credential at its provider, then update the GitHub Environment secret or variable.
3. **Apply:** `mode=apply` for preview. Production applies on the next release, or immediately via *Production Release Readiness* `mode=apply`.
4. **Smoke verify:**

   | Surface | Signal |
   |---------|--------|
   | Preview GW | `/dashboard/organization/integrations` — Connect / sync users |
   | Preview QB | Connect sandbox company; `quickbooks_credentials` row present |
   | Production GW/QB | Repeat on `equipqr.app` after the production apply |

5. **Re-check:** `mode=check` must exit 0 before closing a rotation task.

### Preview OAuth alignment checklist

For each environment that supports Google Workspace OAuth, match the client ID
in the browser build to the client ID on that environment's Edge Functions.
The GitHub environment variable `GOOGLE_WORKSPACE_CLIENT_ID` supplies
`VITE_GOOGLE_WORKSPACE_CLIENT_ID`. Keep the matching `GOOGLE_WORKSPACE_CLIENT_SECRET`
on the server. Verify the callback for the chosen backend separately.
See [preview branch secrets](../how-to/configure-supabase-branch-secrets.md).

## Local-only credentials

Human logins and personal tokens are not automation configuration. They are not stored in GitHub or the repository. Export them in your own shell (or an untracked file you source) when a helper needs them:

| Helper | Environment variables |
|---|---|
| `bash dev/e2e/env.sh google-business` | `GOOGLE_BUSINESS_EMAIL`, `GOOGLE_BUSINESS_PASSWORD`, optional `GOOGLE_BUSINESS_TOTP_SECRET`, `GOOGLE_BUSINESS_BACKUP_CODES` |
| `bash dev/e2e/env.sh quickbooks-developer` / `qbo-browser` | `QUICKBOOKS_DEVELOPER_EMAIL`, `QUICKBOOKS_DEVELOPER_PASSWORD`, `QUICKBOOKS_DEVELOPER_TOTP_SECRET` (base32) |
| `bash dev/ops/render-mcp.sh` | `TODIAGRAM_API_KEY`, `GITHUB_MCP_READ_TOKEN`, `GITHUB_MCP_WRITE_TOKEN`, `EQUIPQR_GCP_VIEWER_SA_JSON` (key file path) |
| Cloud-agent Supabase branch helpers | `SUPABASE_ACCESS_TOKEN` |

Verify MCP wiring: `bash dev/ops/doctor.sh`.

---

## Agent access tiers

Default to the lowest tier that completes the task. When blocked, **stop
and ask the maintainer** with a concrete approval request — do not loop
on failing commands.

### Tier a — read-only (no approval needed)

Tier A covers the following access:

- `github-read` MCP, `gcloud` viewer MCP, Supabase MCP reads, Better Stack read tools
- Local `npm test`, lint, scoped verification
- Google Admin / GCP Console browser sign-in via `bash dev/e2e/env.sh google-business` when fixing Workspace or OAuth client blockers

### Tier B — maintainer shell environment (already granted on the dev machine)

Tier B covers the following access:

- The local-only credentials listed above, exported in the maintainer's shell
- `FIRECRAWL_API_KEY` (bounded quota risk)
- Changing GitHub Environment secrets or variables needs the maintainer's explicit approval for that change

### Tier C — browser / OAuth approval (human in the loop)

Tier C covers the following situations:

| Situation | What to ask the maintainer |
| --- | --- |
| MCP server not authenticated | Authorize the server in Cursor → MCP (browser OAuth). Then retry once. |
| Google Workspace connect/disconnect on **preview cloud** only | Complete **Connect Google Workspace** on preview.equipqr.app; the agent watches edge logs / DB row count. Local GW flows are agent-automated via browser MCP. |
| Google Admin Console (2SV, OAuth clients, user security) | Prefer agent browser sign-in with `bash dev/e2e/env.sh google-business` first; ask only if the credentials are not exported or the change needs personal approval. |
| GCP mutation needed | Approve **gcloud-write** / editor SA impersonation for the exact change. Use `bash dev/e2e/env.sh google-business` for Console UI edits when impersonation is blocked. Never `gcloud config set account`. |
| GitHub mutation beyond agent PAT | Approve **github-write** MCP or run the exact `gh` command. |
| Supabase production promotion | Explicit `/release` or hotfix language only. |
| Cursor Smart Mode blocks a command | User approves via the native approval card; agent retries with `request_smart_mode_approval` when applicable. |

When blocked:

1. State the **exact** missing capability (for example "GOOGLE_BUSINESS_PASSWORD not exported", not "credentials broken").
2. Propose the **smallest** approval path (one MCP auth, one browser click, one detached script).
3. After approval, **verify** with a read-only check before claiming success.

## MCP and vendor access tiers

Installed to `~/.cursor/mcp.json` from `dev/mcp.template.json` (tokens resolve from `${env:NAME}` at launch):

| MCP entry | Tier | Notes |
|---|---|---|
| `github-read` | Read | Default PR/issue inspection |
| `github-write` | Write | Mutates GitHub; maintainer approval for destructive ops |
| `gcloud` | Read | Viewer SA JSON |
| `gcloud-write` | Write | Impersonates editor SA via `CLOUDSDK_AUTH_IMPERSONATE_SERVICE_ACCOUNT` |
| `supabase` plugin | Mixed | Prefer read; migrations/production need explicit scope |
| Plugin MCPs (Grafana, and so on) | Varies | First use may open **browser OAuth** in Cursor MCP settings |

When an MCP call returns auth errors, ask the maintainer to complete OAuth in **Cursor → Settings → MCP**, then retry once.

---

## Escalation template for agents

When blocked, post:

1. **Blocked on:** (for example, "GitHub production secret update", "Supabase production migrate", "Google OAuth consent")
2. **Already tried:** (for example, "sync check reports DRIFT on VITE_SUPABASE_URL")
3. **Request:** (for example, "Please authorize Supabase MCP for project ymxkzronkhwxzcdcbnwq" or "Please click Connect Google Workspace on preview integrations page")
4. **Verify after:** (for example, "Confirm that the `google_workspace_credentials` row count equals 1")

---

## Related docs

The following pages cover related topics:

- `docs/operations/reference/cloud-admin-access.md` — GCP org posture
- `docs/operations/how-to/configure-google-workspace-oauth.md` — Connect contract and OAuth redirects
- [Rotate-and-verify playbook](#rotate-and-verify-playbook-preview--production) — rotation procedure for preview and production secrets
- `docs/engineering/how-to/set-up-developer-environment.md` — human developer onboarding
- `AGENTS.md` — slim index only; do not copy this runbook back there
