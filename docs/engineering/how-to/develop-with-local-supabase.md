# Local Supabase development guide

This guide covers setting up your local environment to work with Supabase, including cloning production data, working on edge functions, and ensuring migrations stay synchronized.

## Prerequisites

### Required software

Install the following software:

- **Node.js** — must satisfy `engines.node` in the root [`package.json`](https://github.com/Columbia-Cloudworks-LLC/EquipQR/blob/main/package.json) (currently **Node 24.x LTS**). Use the latest **24.x** LTS release. [Download here](https://nodejs.org/)
- **npm** (comes with Node.js) - The project uses npm exclusively
- **Ubuntu 24.04** — the supported development OS (GitHub Codespaces, WSL2, or native Linux). See [Developer Setup](./set-up-developer-environment.md).
- **Docker Engine** — required for local Supabase. Inside WSL2 this can be Docker Engine or Docker Desktop's WSL integration. On Windows, do not rely on a second Windows-only stack; `dev-start.bat` enters Ubuntu and uses Docker there.
- **Git** - [Download here](https://git-scm.com/)

### Supabase CLI installation

**⚠️ IMPORTANT: Supabase CLI should NOT be installed globally.**

The Supabase CLI is included as a dev dependency in this project. After running `npm ci`, you can use it via `npx`:

```bash
# Install project dependencies (includes Supabase CLI)
npm ci

# Verify Supabase CLI is available
npx supabase --version
```

The CLI version is pinned in root `package.json` as a devDependency (patch semver, for example, `~2.77.x`). After `npm ci`, `npx supabase --version` should match the resolved package.

**Why not global installation?:**
- Global installation via `npm install -g supabase` is not supported by Supabase
- Using `npx supabase` ensures you're using the version specified in the project
- Prevents version conflicts between different projects
- Ensures all team members use the same CLI version

## Step-by-step local setup

> **⚠️ IMPORTANT: This is now the standard workflow for database development.**
>
> All database development should be done locally first, then deployed to production. This guide sets up local Supabase development.

### Step 1: Install dependencies

```bash
# Clone the repository (if not already done)
git clone <repository-url>
cd equipqr

# Install all dependencies including Supabase CLI
npm ci
```

### Step 2: Link to remote Supabase project

Link your local environment to the production project:

```bash
# Login to Supabase
npx supabase login

# Link to your production project (project ID from config.toml)
npx supabase link --project-ref ymxkzronkhwxzcdcbnwq
```

This syncs your local `supabase/config.toml` with the remote project configuration.

### Step 3: Pull migrations from production (initial sync only)

Pull all migrations to ensure your local migrations match production:

```bash
# Pull migrations from remote (for initial setup)
npx supabase db pull

# Verify migrations are in sync
npx supabase migration list
```

**Important**:
- This step is primarily for **initial setup** to sync existing migrations from production
- After initial setup, you develop new migrations locally first
- After pulling, verify migrations match production using the validation script:

```bash
node dev/supabase-fix-migrations.mjs
```

### Step 4: Pull Edge Functions from production

Pull edge functions to get the latest versions:

```bash
# Pull all edge functions
npx supabase functions pull

# Or pull specific function
npx supabase functions pull quickbooks-oauth-callback
```

### Step 5: Start local Supabase instance

> **Preferred workflow**: Run `bash dev/linux/dev.sh start` from the project root. The command launches **`bash dev/linux/dev.sh start`**, then starts Docker, Supabase, Edge Functions serve, the docs site, and Vite. Exit code **`0`** means all four passed health checks. **`-Force`** resets the local DB, regenerates TypeScript types, and re-seeds dev media (equipment/note/work-order images) after Supabase is up — run **`bash dev/linux/dev.sh stop`** first if the dev stack is already running. **`bash dev/linux/dev.sh stop`** launches **`bash dev/linux/dev.sh stop`** for teardown; **`-Force`** there also quits Docker Desktop.

Start a local Supabase instance (PostgreSQL, PostgREST, Auth, Storage, Edge Functions):

```bash
# Start local Supabase (includes database, API, auth, storage, and edge functions)
npx supabase start
```

The command performs the following actions:
- Start PostgreSQL on a local port from `supabase/config.toml` (default `58222`)
- Start PostgREST API on a local port from `supabase/config.toml` (default `58221`)
- Start Auth service
- Start Storage service
- Start Edge Functions runtime

**Note**: First run downloads Docker images and may take a few minutes.

**Get local credentials**:
```bash
# View local Supabase status and credentials
npx supabase status
```

### Step 6: Set up local environment variables

Preferred: use `bash dev/linux/dev.sh start`. The command writes the local Supabase URL and key to `.env.local`. The command reads, but never creates, `.env` and `supabase/functions/.env`; add optional app and Edge integration keys there by hand from `.env.example`, or those integrations stay unconfigured.

Manual fallback: create a `.env.local` file for local Supabase development:

```bash
# Copy example environment file
cp .env.example .env.local
```

Edit `.env.local` with local Supabase credentials (from `npx supabase status` output):

```env
# Local Supabase URLs (from 'supabase start' output)
VITE_SUPABASE_URL=http://localhost:58221
VITE_SUPABASE_ANON_KEY=<local-anon-key-from-supabase-start-output>

# For edge functions that need service role
SUPABASE_SERVICE_ROLE_KEY=<local-service-role-key-from-supabase-start-output>
SUPABASE_URL=http://localhost:58221
SUPABASE_ANON_KEY=<local-anon-key>

# QuickBooks
INTUIT_CLIENT_ID=<your-intuit-client-id>
INTUIT_CLIENT_SECRET=<your-intuit-client-secret>
PUBLIC_SITE_URL=http://localhost:8080

# Google Workspace Integration (if testing locally)
GOOGLE_WORKSPACE_CLIENT_ID=<your-google-workspace-client-id>
GOOGLE_WORKSPACE_CLIENT_SECRET=<your-google-workspace-client-secret>
# OAuth callback URIs derive from VITE_SUPABASE_URL / SUPABASE_URL — no separate redirect base vars
TOKEN_ENCRYPTION_KEY=<generate-with-openssl-rand-base64-32>
KDF_SALT=<generate-unique-salt-with-openssl-rand-base64-32>

# Google Picker (client-side)
VITE_GOOGLE_PICKER_API_KEY=<your-google-picker-browser-api-key>
VITE_GOOGLE_PICKER_APP_ID=<your-google-cloud-project-number>

# Other required secrets
RESEND_API_KEY=<your-resend-key>
TURNSTILE_SECRET_KEY=<your-turnstile-secret>
```

> **📋 Full Reference**: See `.env.example` in the project root for a complete list of all environment variables with descriptions and file references.

## Working on Edge Functions locally

### Starting the Edge Functions server

For QuickBooks edge functions (or any edge function):

```bash
# Serve all functions locally
npx supabase functions serve

# Or serve specific function
npx supabase functions serve quickbooks-oauth-callback

# With hot reload and environment variables
npx supabase functions serve --env-file .env.local
```

### Testing Edge Functions locally

The local function server behaves as follows:

1. **Functions run at**: `http://localhost:58221/functions/v1/<function-name>`
2. **Use local anon key** for authenticated requests
3. **Check logs** in the terminal where you're running `supabase functions serve`

**Example: Test QuickBooks OAuth callback**:
```bash
curl -X POST http://localhost:58221/functions/v1/quickbooks-oauth-callback \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <local-anon-key>" \
  -d '{"code": "test", "state": "test"}'
```

### Development workflow for Edge Functions

To change an Edge Function, complete the following steps:

1. **Create a feature branch**:
   ```bash
   git checkout -b feature/quickbooks-edge-function-update
   ```

2. **Make changes to edge functions**:
   - Edit files in `supabase/functions/quickbooks-oauth-callback/`
   - Test locally using `npx supabase functions serve`
   - Verify functionality before committing

3. **Test thoroughly**:
   - Test all code paths
   - Verify error handling
   - Check logs for issues

4. **Before committing**:
   - Ensure migrations are in sync (see the "Migration Management" section below)
   - Verify no migrations were accidentally modified
   - Run validation scripts

## Migration management

> **⚠️ IMPORTANT: Local-First Development**
>
> **All database migrations must be developed and tested locally before deploying to production.**
>
> The standard workflow is:
> 1. **Create migration locally**
> 2. **Test locally** with `npx supabase db reset`
> 3. **Deploy to production** only after successful local testing

### Creating new migrations

**Standard workflow for creating new migrations:**

1. **Create the migration file**:
   ```bash
   npm run db:migration:new -- your_migration_name
   ```

   **Do not use bare `npx supabase migration new` in Cursor agent terminals.** The CLI reads SQL from stdin; agent shells keep stdin open, which can hang indefinitely. `db:migration:new` wraps the pinned local CLI with an immediate EOF and a 30s timeout.

2. **Write your migration SQL** in the generated file in `supabase/migrations/`

3. **Test locally** (REQUIRED before production deployment):
   ```bash
   # Reset local database and apply all migrations (including your new one)
   npx supabase db reset
   
   # Verify schema matches expectations
   npx supabase db diff
   ```

4. **Deploy to production** (only after local testing succeeds):
   ```bash
   npx supabase db push --linked
   ```

### Verifying migrations before committing

**CRITICAL**: Before committing, verify migrations match production:

```bash
# Check migration filenames are valid
node dev/supabase-fix-migrations.mjs

# Verify no migrations were accidentally modified
git diff supabase/migrations/

# Check for missing migrations
node dev/check-missing-migrations.mjs
```

### Migration safety rules

Follow these rules for every migration:

1. **Never modify existing migration files**:
   - If a migration is already in production, do NOT change it
   - Create a new migration to fix issues

2. **If you accidentally modified a migration**:
   ```bash
   # Checkout the original version from main/master
   git checkout main -- supabase/migrations/<migration-file>

   # Or reset all migrations to match main
   git checkout main -- supabase/migrations/
   ```

3. **Production is the source of truth**:
   - Always check production migrations before making changes
   - Use Supabase MCP tools or Dashboard to verify production state
   - Local files must match production timestamps exactly

## Testing before committing

### 1. Test Edge Function locally

```bash
# Start local Supabase
npx supabase start

# Serve functions
npx supabase functions serve --env-file .env.local

# Test your function (use Postman, curl, or your app)
```

### 2. Test database changes (if any)

```bash
# Reset local DB and apply all migrations
npx supabase db reset

# Verify schema matches expectations
npx supabase db diff
```

### 3. Verify migrations match production

```bash
# Check for missing migrations
node dev/check-missing-migrations.mjs

# Validate migration filenames
node dev/supabase-fix-migrations.mjs
```

## Commit workflow

### Only commit when confirmed working

To commit your work, complete the following steps:

1. **Stage only the files you want**:
   ```bash
   # Stage edge function changes
   git add supabase/functions/quickbooks-oauth-callback/

   # Stage new migrations (if any)
   git add supabase/migrations/<new-migration-if-any>

   # Review what you're committing
   git status
   ```

2. **Commit**:
   ```bash
   git commit -m "feat: update QuickBooks edge function"
   ```

3. **Push**:
```bash
git push origin feature/quickbooks-edge-function-update
```

## Deploying Edge Functions

After testing locally and confirming everything works:

```bash
# Deploy specific function
npx supabase functions deploy quickbooks-oauth-callback

# Or deploy all functions
npx supabase functions deploy

# Deploy with secrets (set in Supabase Dashboard)
# Secrets must be configured separately in Dashboard > Edge Functions > Secrets
```

## Syncing migrations after deployment

After deploying migrations to production:

1. **Pull latest migrations**:
   ```bash
   npx supabase db pull
   ```

2. **Verify sync**:
```bash
node dev/check-missing-migrations.mjs
node dev/supabase-fix-migrations.mjs
```

## Best practices summary

### 1. Develop and test locally first (PRIMARY WORKFLOW)

**All database development follows this standard workflow:**

```bash
# Start local Supabase instance
npx supabase start

# Create and test migrations locally
npm run db:migration:new -- your_migration_name
npx supabase db reset  # Test the migration

# Test edge functions locally
npx supabase functions serve --env-file .env.local
```

**Key principle**: All database changes must be tested locally with `npx supabase db reset` before deploying to production.

### 2. Sync with production (initial setup only)

**Pull from production for initial setup or to sync existing migrations:**

```bash
# Pull migrations from production (for initial sync or to get latest changes)
npx supabase db pull
npx supabase functions pull
```

**Note**: This is primarily for initial setup or when syncing changes made by other developers. Your daily workflow should be local-first.

### 3. Never modify existing migrations

Apply the following checks before you touch a migration file:

- Check `git log` to see if a migration was already deployed
- Use `node dev/check-missing-migrations.mjs` to verify
- Production is the source of truth for migration timestamps
- If a migration is already in production, create a new migration to fix issues

### 4. Use validation scripts

```bash
# Before every commit
node dev/supabase-fix-migrations.mjs

# Check for missing migrations
node dev/check-missing-migrations.mjs
```

### 5. Deploy to production only after local testing

**Only deploy after successful local testing:**

```bash
# Deploy migrations to production (after local testing succeeds)
npx supabase db push --linked

# Deploy edge functions to production
npx supabase functions deploy
```

## Troubleshooting

### Migrations out of sync

```bash
# 1. Check what's in production (use Supabase MCP tools or Dashboard)
# 2. Pull from production
npx supabase db pull

# 3. If local has extra migrations not in production, check if they were deployed
# 4. If production has migrations not in local, they will be pulled by db pull
# 5. Never rename migrations that are already in production
```

### Edge Functions do not start

```bash
# Check Supabase is running
npx supabase status

# Restart Supabase
npx supabase stop
npx supabase start

# Check function logs
npx supabase functions serve --debug
```

### Docker issues

If Docker is not running or having issues:

```bash
# Check Docker status
docker ps

# Restart Docker Desktop
# Then restart Supabase
npx supabase stop
npx supabase start
```

### Port conflicts

If local Supabase ports are blocked or already in use:

```bash
# Stop Supabase
npx supabase stop

# Check what's using the ports
# Windows: netstat -ano | findstr :<api_port>
# Mac/Linux: lsof -i :<api_port>
# Get api_port from: npx supabase status (or supabase/config.toml [api] port)

# dev-start.bat automatically reconciles Supabase ports in config.toml
# to avoid Windows excluded ranges; rerun dev-start.bat first.
```

## Generated volume seed data (#1164)

Committed files under `supabase/seeds/` are the **durable core** — test users, Playwright fixture UUIDs, PM templates, and the small cross-org scenario matrix. Bulk inventory, alternate groups, extra equipment, work orders with consumed parts, parts RBAC grants, and operator check-ins are **generated on demand** into `supabase/seeds/generated/` (gitignored) by `dev/seed-data/generate-seeds.ts`.

Each entry point behaves as follows:

| Entry point | Behavior |
| ----------- | ---------- |
| `bash dev/linux/dev.sh reset` | Regenerates at `-SeedScale` (default 1), then `supabase db reset` |
| `npm run test:e2e:critical reset-db` / `bash dev/linux/user-regression.sh -ResetDb` | Regenerates at scale 1, then resets |
| `npm run seed:generate [-- --scale N]` | Manual regeneration only (no DB reset) |

Generation is deterministic (seeded RNG + counter UUIDs). Guardrail tests live in `dev/seed-data/generate-seeds.test.ts`. See `supabase/seeds/README.md` for domain breakdown and E2E safety contracts (generated UUID prefixes stay disjoint from durable-core fixtures; Apex stays empty for operator check-ins and inventory RBAC deny paths).

## Common commands reference

```bash
# ---- One-click dev environment (Windows) ----
bash dev/linux/dev.sh start                      # Supabase + Edge Functions + docs + Vite (strict health)
bash dev/linux/dev.sh reset               # Regenerate volume seeds, DB reset, types, seed dev media, then full stack (stop first if running)
bash dev/linux/dev.sh reset -SeedScale 5  # Same with 5x generated inventory/equipment/work-order volume (#1164)
bash dev/linux/dev.sh stop                       # Stop Vite, docs, Edge serve, Supabase Docker; sweep ports
bash dev/linux/dev.sh stop -Force                # Same + quit Docker Desktop

# ---- Supabase CLI commands (always use npx) ----
npx supabase --version              # Check version
npx supabase login                   # Login to Supabase
npx supabase link --project-ref <id> # Link to project
npx supabase start                   # Start local instance
npx supabase stop                    # Stop local instance
npx supabase status                  # Check status
npx supabase db pull                 # Pull migrations
npx supabase db push                 # Push migrations
npx supabase db reset                # Reset local database
npx supabase migration list          # List migrations
npm run db:migration:new -- <name>   # Create new migration (agent-safe wrapper)
npx supabase functions serve         # Serve functions locally
npx supabase functions deploy <name> # Deploy function
npx supabase functions pull          # Pull functions from remote
npx supabase gen types typescript --local > src/integrations/supabase/types.ts  # Generate types

# ---- Validation scripts ----
node dev/supabase-fix-migrations.mjs      # Validate migration filenames
node dev/check-missing-migrations.mjs    # Check for missing migrations
```

## Additional resources

The following external pages give more detail:

- [Supabase CLI Documentation](https://supabase.com/docs/reference/cli/introduction)
- [Supabase Local Development](https://supabase.com/docs/guides/cli/local-development)
- [Edge Functions Development](https://supabase.com/docs/guides/functions/local-development)
- [Database Migrations Guide](./write-database-migrations.md)

This workflow ensures your migrations stay in sync with production and allows you to test edge functions locally before committing changes.
