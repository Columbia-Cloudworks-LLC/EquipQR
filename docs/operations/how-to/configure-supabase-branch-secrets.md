# Supabase branch secrets configuration

> **Current live vs target:** `preview.equipqr.app` still uses the **production**
> Supabase project (`supabase.equipqr.app`) today. The approved target is a
> **new persistent preview branch** with secrets restored from
> the GitHub `preview` environment secrets; see `docs/operations/concepts/preview-persistent-branch.md`.
> This guide should be read as the branch-secrets runbook for that target
> cutover, not as proof that the cutover is already live.

This guide documents the Edge Function secrets that must be configured for each
Supabase branch (production, the planned persistent preview branch, and any
other branch that intentionally serves Edge traffic).

## Overview

Supabase Edge Functions use environment variables (secrets) that are **branch-specific**. Branch-specific secrets have the following consequences:
- Secrets set for the production branch are **not** available in the preview branch
- Secrets set for the preview branch are **not** available in the production branch
- You must configure secrets separately for each branch that uses Edge Functions

## Where to configure secrets

Secrets are configured in the Supabase Dashboard:

1. Navigate to your Supabase project
2. Switch to the branch you want to configure (using the branch dropdown in the top navigation)
3. Go to **Project Settings** → **Edge Functions** → **Secrets**
4. Add or update secrets for that specific branch

## Required secrets for the persistent preview branch

The persistent preview branch requires the following secrets to be configured
once the cutover in `preview-persistent-branch.md` begins.

### Core Supabase configuration

Set the following core Supabase secrets:

| Secret Name | Required For | Example Value | Notes |
|------------|--------------|---------------|-------|
| `SUPABASE_URL` | All Edge Functions | `https://<persistent-preview-branch-ref>.supabase.co` | **Must be the persistent preview branch URL** |
| `SUPABASE_SERVICE_ROLE_KEY` | Most Edge Functions | `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...` | Service role key for preview branch |
| `SUPABASE_ANON_KEY` | Some Edge Functions | `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...` | Anon key for preview branch |

### Application configuration

Set the following application secrets:

| Secret Name | Required For | Example Value | Notes |
|------------|--------------|---------------|-------|
| `PUBLIC_SITE_URL` | `send-invitation-email`, OAuth callbacks | `https://preview.equipqr.app` | **Canonical public app origin for preview** |
| `PRODUCTION_URL` | Legacy fallback for `PUBLIC_SITE_URL` | `https://preview.equipqr.app` | Deprecated — migrate to `PUBLIC_SITE_URL` |
| `DFY_OPERATOR_USER_IDS` | `dfy-provisioning` | `uuid-1,uuid-2` | Comma-separated `auth.users` IDs of EquipQR operators **in this project** (IDs differ per project). Empty or missing means nobody is an operator. Synced from the GitHub environment secret of the same name. |

### Email service

Set the following email secrets:

| Secret Name | Required For | Example Value | Notes |
|------------|--------------|---------------|-------|
| `RESEND_API_KEY` | `send-invitation-email` | `re_...` | Resend API key for sending invitation emails |

### Authentication & security

Set the following authentication and security secrets:

| Secret Name | Required For | Example Value | Notes |
|------------|--------------|---------------|-------|
| `TURNSTILE_SECRET_KEY` | Supabase Auth, privacy requests, quick forms and operator check-ins | `0x...` | Set the private verification key in GitHub environment secrets. |

### Encryption & cryptography

Set the following encryption secrets:

| Secret Name | Required For | Example Value | Notes |
|------------|--------------|---------------|-------|
| `TOKEN_ENCRYPTION_KEY` | Google Workspace OAuth functions | Base64 string | **Required.** Encrypts OAuth refresh tokens at rest. Generate with: `openssl rand -base64 32` |
| `KDF_SALT` | Google Workspace OAuth functions | Base64 string | **Optional but recommended.** Deployment-specific salt for PBKDF2 key derivation. Provides defense-in-depth. Generate with: `openssl rand -base64 32`. ⚠️ **Do not change during normal operations.** If rotation is required (for example, suspected compromise), first deploy a migration that can derive keys with both the old and new salt, re-encrypt all existing tokens with the new parameters, and only then update this secret. A change to `KDF_SALT` without a migration makes existing encrypted tokens unreadable. |

### Google Maps integration

Set the following Google Maps secrets:

| Secret Name | Required For | Example Value | Notes |
|------------|--------------|---------------|-------|
| `GOOGLE_MAPS_SERVER_KEY` | `geocode-location`, `places-autocomplete` | `AIza...` | Google Maps API key used server-side. Legacy `GOOGLE_MAPS_API_KEY` still accepted as fallback. |
| `GOOGLE_MAPS_BROWSER_KEY` | `public-google-maps-key` | `AIza...` | Google Maps API key exposed to browser (can be same as above). Legacy `VITE_GOOGLE_MAPS_BROWSER_KEY` still accepted as fallback. |
| `GOOGLE_MAPS_MAP_ID` | `public-google-maps-key` | `1a2b3c...` | **Optional.** Cloud-managed Map ID enabling vector basemaps + AdvancedMarkerElement. When absent the Fleet Map falls back to a raster basemap with legacy markers. |

> ⚠️ **The browser key value is only half the configuration.** Even after the secret is provisioned on the Supabase project, Google rejects the key at runtime with `RefererNotAllowedMapError` if the page URL is not in the key's HTTP-referrer allowlist on the upstream **Google Cloud project**. See [Google Maps API key — HTTP referrer allowlist](#google-maps-api-key--http-referrer-allowlist) below.

### QuickBooks integration

Set the following QuickBooks secrets:

| Secret Name | Required For | Example Value | Notes |
|------------|--------------|---------------|-------|
| `INTUIT_CLIENT_ID` | All QuickBooks functions | `Q0...` | QuickBooks OAuth client ID — **Development** keys on preview/local, **Production** keys on main |
| `INTUIT_CLIENT_SECRET` | All QuickBooks functions | `...` | QuickBooks OAuth client secret (pair with client ID tier above) |
| `QBO_USE_SANDBOX` | All QuickBooks functions | `true` | **Preview only.** Routes QBO Data API calls to `sandbox-quickbooks.api.intuit.com`. Comes from the GitHub `preview` environment; must **not** be set on production. |

> **Preview/local sandbox contract:** Use Intuit Developer Portal **Development** keys (`INTUIT_CLIENT_ID` / `INTUIT_CLIENT_SECRET`) together with `QBO_USE_SANDBOX=true`. OAuth connects sandbox companies; invoice links use `app.sandbox.qbo.intuit.com`. Production (`main`) uses Production keys with no `QBO_USE_SANDBOX`.

OAuth callback URIs are derived from `SUPABASE_URL` — do **not** set `QB_OAUTH_REDIRECT_BASE_URL` or `GW_OAUTH_REDIRECT_BASE_URL` for normal environments. See [URL config external cleanup](./clean-up-external-url-config.md).

### GitHub integration (bug reporting)

Set the following GitHub secrets:

| Secret Name | Required For | Example Value | Notes |
|------------|--------------|---------------|-------|
| `GITHUB_PAT` | `create-ticket` | `github_pat_...` | GitHub Personal Access Token (fine-grained) with **Issues: Read and write** permission scoped to `Columbia-Cloudworks-LLC/EquipQR`. Generate at: [GitHub Settings > Fine-grained tokens](https://github.com/settings/tokens?type=beta) |
| `GITHUB_WEBHOOK_SECRET` | `github-issue-webhook` | Random hex string | Shared secret for HMAC-SHA256 webhook signature verification. Must match the secret configured in GitHub repo Settings > Webhooks. Generate with: `openssl rand -hex 32` |

## Edge Functions and their required secrets

### Core functions

#### `send-invitation-email`
This function requires the following secrets:

- `RESEND_API_KEY` ✅
- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅
- `PUBLIC_SITE_URL` ✅ (or legacy `PRODUCTION_URL`)

#### `geocode-location`
This function requires the following secrets:

- `GOOGLE_MAPS_SERVER_KEY` ✅ (legacy `GOOGLE_MAPS_API_KEY` accepted as fallback)
- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅

#### `public-google-maps-key`
This function requires the following secrets:

- `GOOGLE_MAPS_BROWSER_KEY` ✅ (legacy `VITE_GOOGLE_MAPS_BROWSER_KEY` accepted as fallback)
- `GOOGLE_MAPS_MAP_ID` ⚠️ (Optional — unlocks vector basemaps + AdvancedMarkerElement)

#### Public check-ins, quick forms and privacy requests

Store `TURNSTILE_SECRET_KEY` in the GitHub environment secrets for each branch.

### Operator functions

#### `dfy-provisioning`
This function requires the following secrets:

- `SUPABASE_URL` ✅
- `SUPABASE_ANON_KEY` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅
- `DFY_OPERATOR_USER_IDS` ✅ (without it the function refuses every caller)

### QuickBooks functions

#### `quickbooks-oauth-callback`
This function requires the following secrets:

- `INTUIT_CLIENT_ID` ✅
- `INTUIT_CLIENT_SECRET` ✅
- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅
- `PUBLIC_SITE_URL` ✅ (or legacy `PRODUCTION_URL`)

#### `quickbooks-refresh-tokens`
This function requires the following secrets:

- `INTUIT_CLIENT_ID` ✅
- `INTUIT_CLIENT_SECRET` ✅
- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅

#### `quickbooks-search-customers`
This function requires the following secrets:

- `INTUIT_CLIENT_ID` ✅
- `INTUIT_CLIENT_SECRET` ✅
- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅

#### `quickbooks-export-invoice`
This function requires the following secrets:

- `INTUIT_CLIENT_ID` ✅
- `INTUIT_CLIENT_SECRET` ✅
- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅

### Bug reporting

#### `create-ticket`
This function requires the following secrets:

- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅
- `GITHUB_PAT` ✅

#### `github-issue-webhook`
This function requires the following secrets:

- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅
- `GITHUB_WEBHOOK_SECRET` ✅

### Other functions

#### `resolve-inventory-scan`
This function requires the following secrets:

- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅

#### `part-detail`
This function requires the following secrets:

- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅

#### `import-equipment-csv`
This function requires the following secrets:

- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅

### Google Workspace integration functions

#### `google-workspace-oauth-callback`
This function requires the following secrets:

- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅
- `TOKEN_ENCRYPTION_KEY` ✅
- `KDF_SALT` ⚠️ (Optional but recommended for defense-in-depth)
- `GOOGLE_WORKSPACE_CLIENT_ID` ✅
- `GOOGLE_WORKSPACE_CLIENT_SECRET` ✅

#### `google-workspace-sync-users`
This function requires the following secrets:

- `SUPABASE_URL` ✅
- `SUPABASE_SERVICE_ROLE_KEY` ✅
- `TOKEN_ENCRYPTION_KEY` ✅
- `KDF_SALT` ⚠️ (Optional but recommended for defense-in-depth)
- `GOOGLE_WORKSPACE_CLIENT_ID` ✅
- `GOOGLE_WORKSPACE_CLIENT_SECRET` ✅

### Google picker configuration (Client-Side, not Supabase secrets)

Google Picker values are browser/client configuration and should be stored as client env vars (for example in Vercel and local `.env` files):

- `VITE_GOOGLE_WORKSPACE_CLIENT_ID` (shared OAuth web client used by Workspace callback flow and browser Picker token flow)
- `VITE_GOOGLE_PICKER_API_KEY`
- `VITE_GOOGLE_PICKER_APP_ID` (Google Cloud project number)
- `VITE_GOOGLE_PICKER_CLIENT_ID` is not used and should not be configured.

Do **not** add Picker values to Supabase Edge Function secrets.

## Configuration steps for the persistent preview branch

### Step 1: Switch to the persistent preview branch

To switch to the persistent preview branch, complete the following steps:

1. Open Supabase Dashboard
2. Use the branch dropdown in the top navigation
3. Select the new persistent preview branch created for `preview.equipqr.app`
   (not production `ymxkzronkhwxzcdcbnwq`, and not retired
   `olsdirkvvfegvclbpgrg`)

### Step 2: Get preview branch credentials

To get the preview branch credentials, complete the following steps:

1. Navigate to **Settings** → **API**
2. Copy the following values:
   - **Project URL**: `https://<persistent-preview-branch-ref>.supabase.co`
   - **anon/public key**: Use this for `SUPABASE_ANON_KEY`
   - **service_role key**: Use this for `SUPABASE_SERVICE_ROLE_KEY` (⚠️ Keep this secret!)

### Step 3: Configure secrets

To configure the secrets, complete the following steps:

1. Navigate to **Project Settings** → **Edge Functions** → **Secrets**
2. Add each required secret:

```bash
# Core Supabase Configuration
SUPABASE_URL=https://<persistent-preview-branch-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<preview-branch-service-role-key>
SUPABASE_ANON_KEY=<preview-branch-anon-key>

# Application Configuration
PUBLIC_SITE_URL=https://preview.equipqr.app
DFY_OPERATOR_USER_IDS=<operator-user-id-1>,<operator-user-id-2>

# Email Service
RESEND_API_KEY=<your-resend-api-key>

# Authentication
TURNSTILE_SECRET_KEY=<your-turnstile-secret>

# Google Maps
GOOGLE_MAPS_SERVER_KEY=<your-google-maps-api-key>
GOOGLE_MAPS_BROWSER_KEY=<your-google-maps-api-key>
GOOGLE_MAPS_MAP_ID=<optional-google-maps-cloud-map-id>

# GitHub Integration (Bug Reporting)
GITHUB_PAT=<your-github-pat>
GITHUB_WEBHOOK_SECRET=<your-github-webhook-secret>

# QuickBooks (if enabled)
INTUIT_CLIENT_ID=<your-intuit-client-id>
INTUIT_CLIENT_SECRET=<your-intuit-client-secret>

# Google Workspace Integration (if enabled)
GOOGLE_WORKSPACE_CLIENT_ID=<your-google-workspace-client-id>
GOOGLE_WORKSPACE_CLIENT_SECRET=<your-google-workspace-client-secret>
TOKEN_ENCRYPTION_KEY=<generate-with-openssl-rand-base64-32>
KDF_SALT=<generate-unique-salt-with-openssl-rand-base64-32>
```

### Step 4: Verify configuration

After setting secrets, verify they're working:

1. Test an Edge Function that uses the secrets
2. Check function logs in **Edge Functions** → **Logs**
3. Look for any "Missing environment variable" errors

## Important notes

### Critical: Branch-specific values

The following values differ on every branch:

- **`SUPABASE_URL`**: Must be the persistent preview branch URL
  (`https://<persistent-preview-branch-ref>.supabase.co`), **not** the
  production URL
- **`PUBLIC_SITE_URL`**: For preview branch, this should be `https://preview.equipqr.app` (the preview deployment URL), NOT `https://equipqr.app`

### Secrets are not synced

Secrets are **not automatically synced** between branches. If you add a new secret to production, you must manually add it to the preview branch as well.

### Security best practices

Follow these security practices:

1. Never commit secrets to version control
2. Use different API keys for preview and production when possible
3. Rotate secrets regularly
4. Use the service role key only in Edge Functions (never expose to client)

## Troubleshooting

### Function returns "missing environment variable"

To fix the missing variable, complete the following checks:

1. Verify you're on the correct branch in Supabase Dashboard
2. Check that the secret is set in **Project Settings** → **Edge Functions** → **Secrets**
3. Ensure the secret name matches exactly (case-sensitive)
4. Redeploy the Edge Function after adding secrets

### Function uses wrong Supabase project

To fix the project mismatch, complete the following checks:

1. Verify `SUPABASE_URL` is set to the correct branch URL
2. Check that `SUPABASE_SERVICE_ROLE_KEY` matches the branch
3. Ensure you're testing on the correct branch

### Email invitations use wrong URL

To fix the invitation URL, complete the following checks:

1. Verify `PUBLIC_SITE_URL` (or legacy `PRODUCTION_URL`) is set correctly for the branch:
   - Production branch: `https://equipqr.app`
   - Preview branch: `https://preview.equipqr.app`

## Google Maps API key — HTTP referrer allowlist

The `GOOGLE_MAPS_BROWSER_KEY` Supabase secret only **delivers** the Google Cloud API key value to the browser. The key itself is then validated by Google's CDN against the **HTTP referrer allowlist** configured on the Google Cloud project — and that allowlist is **not** stored in Supabase, **not** synchronized between Supabase branches, and **not** rotated by the *Sync deployment configuration* workflow. Whenever a new Vercel domain alias, custom domain, or Supabase preview branch is added, the upstream Google Cloud allowlist must be widened by hand.

### Symptom when missing

In the browser DevTools console:

- `Google Maps JavaScript API error: RefererNotAllowedMapError`
- `Your site URL to be authorized: https://<that-domain>/dashboard/fleet-map`
- Followed by `TypeError: Cannot read properties of undefined (reading 'get')` originating in `marker.js` — the downstream crash that occurs because Google Maps half-initializes before rejecting the key.

In the EquipQR UI: the Fleet Map renders the in-app `MapsAuthFailureCard` diagnostic (after [issue #617 follow-up](https://github.com/Columbia-Cloudworks-LLC/EquipQR/issues/617)) listing the exact URL to authorize.

### Required allowlist entries

Set the same allowlist on every Google Cloud API key referenced as `GOOGLE_MAPS_BROWSER_KEY` (Production Supabase project AND each branch project):

- `http://localhost:8080/*` (local dev)
- `https://equipqr.app/*` (Production)
- `https://*.equipqr.app/*` (covers `preview.equipqr.app` and any future custom subdomain alias)
- `https://preview.equipqr.app/*` (explicit Preview entry — keep alongside the wildcard for clarity)

### Operator steps

To update the allowlist, complete the following steps:

1. Open Google Cloud Console → **APIs & Services** → **Credentials** in the GCP project that owns the API key value of `GOOGLE_MAPS_BROWSER_KEY` for the affected Supabase project.
2. Click the API key name to edit it.
3. Under **Application restrictions** → **HTTP referrers**, ensure all the entries above exist. Add any that are missing.
4. Under **API restrictions**, verify only `Maps JavaScript API`, `Places API`, and `Places API (New)` are enabled.
5. Click **Save**. Propagation typically completes within ~1 minute.
6. Reload the affected URL (for example, `https://preview.equipqr.app/dashboard/fleet-map`) and confirm the basemap renders without `RefererNotAllowedMapError` in the console.

### Why this lives outside Supabase

The HTTP-referrer restriction is a property of the Google Cloud API key itself, not of the EquipQR application or its Supabase Edge Function secrets. The Supabase secret only carries the key string; Google validates the referrer header on every Maps API request against the allowlist on the key. The allowlist therefore has the following properties:

- Is **shared** across every Supabase project / environment that resolves to the same physical Google Cloud key.
- Cannot be rotated by the *Sync deployment configuration* workflow (which only touches Supabase secret values).
- Must be re-checked whenever a new domain is brought online (custom domain, Vercel alias, additional preview branch URL).

## Related documentation

The following pages give more detail:

- [Supabase Branching Configuration](https://supabase.com/docs/guides/deployment/branching/configuration)
- [Edge Functions Secrets](https://supabase.com/docs/guides/functions/secrets)
- [Deployment Guide](./deploy-equipqr.md)
