# Better Stack monitoring & status page

> Operational reference for the EquipQR uptime monitors and public status page hosted by Better Stack.

## Overview

Better Stack checks the website, API and sign-in page. Only the web and API checks appear on the [public status page](https://status.equipqr.app/). The private sign-in check verifies the page every five minutes without signing in.

## Monitors

### Web availability

The web availability monitor uses the following settings:

| Field | Value |
|---|---|
| Monitor name | `EquipQR Web` |
| Target URL | `https://equipqr.app/` |
| Check type | HTTP(S) keyword / status code |
| Expected status | 200 |
| Check interval | 3 minutes |
| Regions | US East, US West (or Better Stack default multi-region) |

### Deep health (backend + database)

The deep health monitor uses the following settings:

| Field | Value |
|---|---|
| Monitor name | `EquipQR API Health` |
| Target URL | `https://supabase.equipqr.app/functions/v1/healthcheck` |
| Check type | HTTP(S) keyword |
| Expected status | 200 |
| Expected keyword | `"ok":true` |
| Check interval | 3 minutes |
| Regions | US East, US West (or Better Stack default multi-region) |

The healthcheck endpoint returns JSON with the following contract:

```json
{
  "ok": true,
  "service": "healthcheck",
  "environment": "production",
  "checked_at": "2026-04-04T12:00:00.000Z",
  "checks": {
    "db": {
      "ok": true,
      "latency_ms": 12
    },
    "queues": {
      "ok": true,
      "status": "healthy"
    }
  }
}
```

When the database check fails or times out, the endpoint returns HTTP 503 with `"ok": false` and an `error_code` field in `checks.db`.

### Check queue delays separately

Keep the public API monitor on the default endpoint. Queue delays appear in the response body without changing the public HTTP status. To alert on delays, use a separate private check for `GET /functions/v1/healthcheck?check=queues` and require HTTP 200. Test this on an isolated stack first. Leave the persistent preview scheduler and its backlog alone.

The private check returns HTTP 200 for `healthy` when the database responds and neither queue has visible work older than 15 minutes. Empty queues count as healthy. If a visible message exceeds that age, the check returns HTTP 503 with `delayed`. Missing or incomplete metrics produce HTTP 503 with `unknown`.

Inspect `select * from public.monitoring_queue_health()` in the SQL editor with an authorized operator account. The function reports each queue's oldest visible age in seconds and its archive count for the past 24 hours. An empty queue has a null age. Delayed messages and messages under a delivery lease stay out of this check until visible. Keep these details out of the public response.

### Connect the two job heartbeats

The two private email checks in [#1871](https://github.com/Columbia-Cloudworks-LLC/EquipQR/issues/1871) stay pending until their first successful ping. The code skips a missing URL.

Before promotion, save the two distinct private URLs as GitHub **production** environment secrets. Keep them out of preview, browser variables, logs and tickets. Let the production readiness workflow sync the secrets and deploy the functions.

**Notifications and exports** use `BETTER_STACK_QUEUE_HEARTBEAT_URL`. The worker must read both queues and process messages without failures. Expect one ping per minute with three minutes of grace.

**QuickBooks token refresh** uses `BETTER_STACK_QUICKBOOKS_HEARTBEAT_URL`. The scan and every due refresh must succeed. Expect one ping every 15 minutes with five minutes of grace.

Check that the first scheduled runs leave Pending. A manual ping can hide a missed run. Match each success against the job logs. Rehearse a missed run and recovery using a separate test monitor.

The environment name check flags missing secrets. A production configuration dry run also rejects missing, malformed or duplicate destinations without contacting Better Stack. An active rollout warns about these problems so a missing heartbeat cannot interrupt a deployment after migrations. Check the names and cadence before promotion and verify two scheduled successes for each job after release.

An idle scan can succeed. A partial job can return HTTP 200 without sending a heartbeat. A failed ping never retries the business operation. To roll back, pause the affected heartbeat before reverting its sender. Remove retired secrets from both GitHub and Supabase.

### Investigate missed work

Compare the last heartbeat with Cron history, Postgres scheduling warnings and HTTP failures. A scheduler can skip dispatch and still record success. Check both sides of the request in the [key inventory](../reference/supabase-key-inventory.md).

Check worker logs for `queue-read-error`, `message-expired`, `message-invalid-age` and `message-expiry-deferred`. The worker archives notifications older than one hour and exports older than 24 hours before dispatch. A message exactly at its limit remains eligible.

Confirm that an expired pending export shows “Export expired. Run it again.” A processing job keeps its message. Investigate repeated deferrals against the current job lease. If expiry behaves incorrectly, pause the affected consumer before rollback. Preserve archives and never replay them automatically.

## Public status page

The public status page uses the following settings:

| Field | Value |
|---|---|
| Status page title | EquipQR Status |
| Status page URL | `https://status.equipqr.app` |
| Better Stack subdomain | `equipqr.betteruptime.com` |
| Components shown | EquipQR Web, EquipQR API Health |
| History / uptime chart | Enabled (90-day history) |

## DNS / custom domain setup

`status.equipqr.app` points to the Better Stack-hosted status page via a CNAME record.

### Steps

To set up the custom domain, complete the following steps:

1. In the Better Stack status page settings, enable the custom domain and note the **CNAME target** provided.
2. In the **Vercel dashboard** for `equipqr.app` DNS:
   - Navigate to the domain `equipqr.app` > DNS Records.
   - Add a CNAME record:
     - **Name:** `status`
     - **Value:** `statuspage.betteruptime.com`
     - **TTL:** Auto / 300
3. Wait for DNS propagation (typically < 5 minutes on Vercel).
4. Verify: `https://status.equipqr.app` should load the Better Stack status page.

| DNS Record | Type | Name | Value |
|---|---|---|---|
| Status page CNAME | CNAME | `status` | `statuspage.betteruptime.com` |

## Alert policy

The alert policy uses the following settings:

| Setting | Value |
|---|---|
| Alert recipients | Managed in Better Stack (on-call team member email) |
| Escalation policy | Email immediately on incident confirmation |
| Incident confirmation | Confirmed after 2 consecutive failures |
| Recovery notification | Enabled |

## Healthcheck Edge Function details

The healthcheck Edge Function has the following properties:

- **Source:** `supabase/functions/healthcheck/index.ts`
- **Database RPC:** `public.monitoring_healthcheck()` (migration `20260404120000`)
- **JWT required:** No (`verify_jwt = false` in `supabase/config.toml`)
- **Timeout:** 5 seconds (returns `503` with `error_code: "timeout"` if exceeded)
- **Methods:** `GET` only (returns `405` for other methods, `OPTIONS` for CORS preflight)

## Maintenance

Apply the following maintenance rules:

- If the healthcheck endpoint changes its response contract, update the Better Stack keyword monitor to match.
- If you move the Supabase project to a new ref, update the deep health monitor URL.
- If `equipqr.app` DNS moves away from Vercel, recreate the `status` CNAME at the new provider.

## Better Stack MCP smoke check

After you install or reconnect the Better Stack Cursor plugin, check MCP connectivity and read access. This check takes under five minutes. Leave monitors, dashboards and incidents unchanged.

### Preconditions

The smoke check has the following preconditions:

- Configure the Better Stack MCP server and sign in.
- MCP server id: `plugin-better-stack-betterstack`.

### Standard 4-step validation

To validate the integration, complete the following steps:

1. **Uptime monitors** — call `uptime_list_monitors_tool`. Pass: no auth/tool errors; expected monitors include **EquipQR Web** and **EquipQR API Health** (see tables above).
2. **Uptime incidents** — call `uptime_list_incidents_tool`. Pass: success; history or empty set with valid status fields.
3. **Telemetry inventory** — call `telemetry_list_sources_tool` or `telemetry_list_applications_tool`. If you use telemetry, expect at least one source or application.
4. **Error tracking visibility** — call `telemetry_list_error_states_tool`, or fall back to `telemetry_list_applications_tool` if error states are not enabled. Pass: success; structured rows or empty-but-valid result.

### Evidence capture template

Record timestamped results (for example, in `tmp/` or your audit notes):

```text
Smoke Check Timestamp (UTC): <YYYY-MM-DD HH:MM:SS>
Server: plugin-better-stack-betterstack

1) uptime_list_monitors_tool -> PASS|FAIL
   Notes: <key monitor names / error details>

2) uptime_list_incidents_tool -> PASS|FAIL
   Notes: <incident summary or empty-valid result>

3) telemetry_list_sources_tool or telemetry_list_applications_tool -> PASS|FAIL
   Notes: <count or key entries>

4) telemetry_list_error_states_tool (or fallback) -> PASS|FAIL
   Notes: <state summary / fallback used>

Overall: PASS|FAIL
Next Action: <none | re-auth | verify team scope | investigate API permissions>
```

### Failure triage

For each error, check the following items:

- **Auth errors:** re-run `mcp_auth` for server `plugin-better-stack-betterstack`.
- **Empty results with expected data:** check Better Stack team/workspace scope and filters.
- **Tool not found:** confirm the plugin version and check that the server loaded the tool descriptors.
- **Intermittent failures:** retry once, log the exact error, then stop (avoid blind retry loops).
