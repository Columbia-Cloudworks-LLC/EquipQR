# Edge Function authentication patterns

This document describes the authentication patterns used in Supabase Edge Functions and which functions are authorized to use the service role key.

## Handler contract

Wrap handlers with `Deno.serve(withCorrelationId(async (req, _ctx) => { ... }))`.
Return JSON via `createJsonResponse` / `createErrorResponse` (pass `{ req }`
for CORS), not handcrafted `Response` bodies. Use `getCorsHeaders(req)`
instead of the deprecated wildcard `corsHeaders`. Best-effort `finally`
cleanup must be wrapped in its own `try/catch` so it cannot override the
primary success response.

Invitation emails: member invites call `send-invitation-email`
synchronously. Resend via `_shared/resend-send-email.ts` native fetch —
do **not** import `npm:resend` in Deno (react-dom crash). Details:
[auth-signup-email-workflow.md](../../operations/concepts/signup-email-workflow.md).

## Overview

Edge Functions can create Supabase clients in two modes:

1. **User-Scoped Client** (`createUserSupabaseClient`) - Uses `SUPABASE_ANON_KEY` + forwards the user's JWT. RLS policies apply.
2. **Admin Client** (`createAdminSupabaseClient`) - Uses `SUPABASE_SERVICE_ROLE_KEY`. Bypasses RLS. **Use sparingly.**

## Default pattern: User-scoped client

Most functions should use the user-scoped client pattern:

```typescript
import { createUserSupabaseClient, requireUser } from "../_shared/supabase-clients.ts";

Deno.serve(async (req) => {
  const supabase = createUserSupabaseClient(req);
  const auth = await requireUser(req, supabase);
  if ("error" in auth) {
    return createErrorResponse(auth.error, auth.status);
  }
  // All queries respect RLS
  const { data } = await supabase.from("equipment").select("*");
});
```

For org-scoped endpoints, compose with helpers from `org-scoped-queries.ts`:

```typescript
import { createUserSupabaseClient, requireUser, createErrorResponse } from "../_shared/supabase-clients.ts";
import {
  geocodeLocationRequestSchema,
  parseJsonBody,
  requireOrgMembership,
  applyOrganizationScope,
} from "../_shared/org-scoped-queries.ts";

Deno.serve(async (req) => {
  const supabase = createUserSupabaseClient(req);
  const auth = await requireUser(req, supabase);
  if ("error" in auth) {
    return createErrorResponse(auth.error, auth.status);
  }

  const parsed = parseJsonBody(geocodeLocationRequestSchema, await req.json());
  if (!parsed.success) {
    return createErrorResponse(parsed.error, parsed.status);
  }

  const access = await requireOrgMembership(supabase, auth.user.id, parsed.data.organizationId);
  if ("error" in access) {
    return createErrorResponse(access.error, access.status);
  }

  const { data } = await applyOrganizationScope(
    supabase.from("geocoded_locations").select("*"),
    access.organizationId,
  );
});
```

## Functions authorized to use service role

The following functions are explicitly authorized to use `createAdminSupabaseClient()` or `SUPABASE_SERVICE_ROLE_KEY`:

### Webhooks (no user context)

The following webhook functions use the service role:

| Function | Reason | Config |
|----------|--------|--------|
| `github-issue-webhook` | GitHub webhook HMAC-SHA256 signature auth; syncs issue status and comments to tickets table | `verify_jwt = false` |

### Cron / background jobs

The following scheduled and background functions use the service role:

| Function | Reason | Config |
|----------|--------|--------|
| `quickbooks-refresh-tokens` | System cron job; requires service role to enumerate credentials | `verify_jwt = true` (requires service role JWT) |
| `send-push-notification` | The queue worker and direct service callers must pass the gateway and the service-role check. PostgREST validates separately issued service JWTs on each query. | `verify_jwt = true` |

### Operator endpoints

Authorization is per user ID, never per organization. `_shared/dfy-operator.ts` checks the caller (from `requireUser()`) against the `DFY_OPERATOR_USER_IDS` Edge secret and requires a confirmed email. A missing or empty allowlist allows nobody. The admin client is created only after that check passes.

The following operator functions use the service role:

| Function | Reason | Config |
|----------|--------|--------|
| `dfy-provisioning` | Done-For-You provisioning: creates and edits organizations nobody has claimed yet. The SQL functions are service-role only and refuse any organization that has an active member (`assert_org_operator_editable`). | `verify_jwt = true` |
| `support-access` | Owner-granted EquipQR Support access. The caller must be the org's active owner, which is checked with the caller's own client and checked again in `grant_support_access`. The admin client is needed only to add the operators (from `DFY_OPERATOR_USER_IDS`) and look up their emails for the notification. Revoking is the owner-only RPC `revoke_support_access`, so it doesn't use this function. | `verify_jwt = true` |

### Special cases (hybrid)

The following functions combine both patterns:

| Function | Reason | Config |
|----------|--------|--------|
| `check-subscription` | Uses user-scoped for auth, admin for subscriber table upsert (self-referential update only) | `verify_jwt = true` |
| `create-ticket` | Uses `requireUser()` for auth with a user-scoped client, and an admin client for ticket insert (to atomically set `github_issue_number`) | `verify_jwt = false` |
| `operator-check-in` | Public QR token load via user-scoped anon RPC; `submit_operator_checkin_public` via service role after CAPTCHA + validation | `verify_jwt = false` |
| `quick-form` | Public QR token load via user-scoped anon/authenticated RPC; `submit_quick_form_public` via service role after CAPTCHA + validation | `verify_jwt = false` |

## Functions using User-Scoped client (RLS enforced)

The following functions use `createUserSupabaseClient()` and rely on RLS:

- `export-report` - Exports data to CSV
- `export-work-orders-excel` - Exports work orders to Excel
- `export-work-orders-to-google-docs` - Creates Google Docs executive packets (also uses admin client for Google token refresh)
- `export-work-orders-to-google-sheets` - Exports work orders to Google Sheets
- `geocode-location` - Geocodes addresses with caching
- `get-google-export-destination` - Returns configured Google Docs export destination
- `set-google-export-destination` - Saves Google Docs export destination
- `import-equipment-csv` - Imports equipment from CSV
- `part-detail` - Returns part details
- `quickbooks-export-invoice` - Exports work orders to QuickBooks
- `quickbooks-oauth-callback` - Handles OAuth callbacks
- `quickbooks-search-customers` - Searches QuickBooks customers
- `resolve-inventory-scan` - Resolves scanned inventory items
- `send-invitation-email` - Sends invitation emails

## Authenticated-user Public-Data endpoints (`verify_jwt = true`, no role gating)

These endpoints require any signed-in user but otherwise return non-secret
operational values to the client. The platform-level JWT check (`verify_jwt = true`
in `supabase/config.toml`) gates anonymous traffic; the function then trusts
that any authenticated user can read the value.

The following functions belong to this category:

| Function | Reason | Security Notes |
|----------|--------|----------------|
| `public-google-maps-key` | Returns the browser API key + optional Map ID needed by every authenticated client to render Fleet Map and address autocomplete | `verify_jwt = true` (anon-key callers receive 401 — verified by `.github/workflows/edge-functions-smoke-test.yml`). The browser key is HTTP-referrer-restricted in Google Cloud Console; secret is loaded via `requireSecret("GOOGLE_MAPS_BROWSER_KEY")`. The "public" in the function name refers to the *value* it returns being non-secret, NOT to anonymous access. |

## Public endpoints (no JWT required)

These endpoints have `verify_jwt = false` and do NOT require authentication:

| Function | Reason | Security Notes |
|----------|--------|----------------|
| `submit-privacy-request` | CCPA/CPRA DSR intake for anonymous submitters | `verify_jwt = false`. Turnstile + per-email rate limits. Optional Bearer JWT links request to account. Admin client used only after input validation. |
| `operator-check-in` | QR token-scoped daily operator check-in load/submit (#1091) | `verify_jwt = false`. `requireOperatorCheckinAssignmentToken()` validates the assignment token via anon RPC before any business logic; service-role RPC used only on submit after CAPTCHA. |
| `quick-form` | QR token-scoped quick form load/submit (#1184) | `verify_jwt = false`. `requireQuickFormToken()` validates the form token via anon/authenticated RPC before any business logic; service-role RPC used only on submit after CAPTCHA. |
| `verify-hcaptcha` | Retired route | Returns HTTP 410. Each protected handler verifies its own challenge. |
| `parts-search` | Deprecated; returns 410 Gone | No DB access |

## Adding new functions

When adding a new Edge Function:

1. **Default to user-scoped client** unless you have a specific reason otherwise
2. If you need admin access, document it in this file and explain why
3. Set appropriate `verify_jwt` in `supabase/config.toml`
4. Add explicit org membership checks even with RLS as defense-in-depth

## Security best practices

### Required secrets (`requireSecret`)

Every Edge Function loads its runtime secrets through the `requireSecret`
helper in `_shared/require-secret.ts`. This helper is the canonical pattern —
do not call `Deno.env.get()` directly for secret-class env vars.

```typescript
import { requireSecret, MissingSecretError } from "../_shared/require-secret.ts";

const FUNCTION_NAME = "my-function";

const apiKey = requireSecret("MY_API_KEY", {
  functionName: FUNCTION_NAME,
  legacyAliases: ["LEGACY_MY_API_KEY"], // optional, in priority order
});
```

When the canonical name and every legacy alias are absent (or empty),
the helper throws a typed `MissingSecretError` whose constructor emits
exactly one structured log line on `console.error`:

```json
{"level":"error","code":"MISSING_REQUIRED_SECRET","function":"my-function","secret":"MY_API_KEY","legacyAliasesChecked":["LEGACY_MY_API_KEY"],"timestamp":"2026-04-18T..."}
```

Operators can grep `"code":"MISSING_REQUIRED_SECRET"` across all Edge
Function logs to find every misconfiguration regardless of which
function fired it.

**Security guarantees:**
- Secret values are NEVER logged, even partially. Only names, the
  function tag, and a presence boolean (via the structured line) ever
  appear on stdout/stderr.
- `createErrorResponse(error)` accepts a `MissingSecretError` and
  forces the generic `"An internal error occurred"` message, so the
  secret name cannot reach the client even if a function forgets to
  catch it explicitly.
- For optional config (graceful degradation), use `optionalSecret`
  instead — it returns `null` and never logs.

### Correlation IDs (`withCorrelationId`)

Wrap your `Deno.serve` handler with `withCorrelationId` to get
end-to-end request correlation:

```typescript
import { withCorrelationId } from "../_shared/supabase-clients.ts";

Deno.serve(withCorrelationId(async (req, ctx) => {
  console.log(JSON.stringify({
    correlation_id: ctx.correlationId,
    step: "function started",
  }));
  // ... your handler ...
}));
```

The wrapper:
- Mints a fresh `crypto.randomUUID()` per request (or reuses an
  inbound `X-Correlation-Id` / `X-Request-Id` header).
- Sets `X-Correlation-Id` on every outbound response.
- Injects `correlation_id` into JSON error bodies so support flows
  can quote the id without parsing headers. Success bodies are
  unchanged for wire-format compatibility.
- Catches any uncaught handler exception, emits an
  `UNCAUGHT_HANDLER_ERROR` structured log with the id, and returns
  a generic 500 (never leaks `error.message` to the client).

### Error message allowlisting

For user-facing endpoints, use `createErrorResponse()` from `supabase-clients.ts` which implements an allowlist approach. Only explicitly safe error messages are exposed to clients; all others are replaced with a generic message and logged server-side.

See `SAFE_ERROR_PATTERNS` in `supabase-clients.ts` for the allowlist and add new patterns when introducing new user-facing error messages.

## Shared utilities

All auth helpers are in `supabase/functions/_shared/`:

- `supabase-clients.ts` - Client creation, auth helpers, `createErrorResponse` allowlist, `withCorrelationId` wrapper
- `org-scoped-queries.ts` - Org membership/admin guards, `withOrgScope` / `withOrgAdminScope`, shared Zod request schemas, `parseJsonBody`, `applyOrganizationScope`
- `require-secret.ts` - `requireSecret` / `optionalSecret` / `MissingSecretError`
- `dfy-operator.ts` - EquipQR operator allowlist (`DFY_OPERATOR_USER_IDS`)
- `cors.ts` - CORS headers (`corsHeaders` static + `getCorsHeaders(req)` validated-origin)
- `crypto.ts` - Token encryption utilities
- `error-message-allowlist.ts` - SAFE_ERROR_PATTERNS for client-facing error strings
