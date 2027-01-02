# Supabase key inventory

[Issue #1702](https://github.com/Columbia-Cloudworks-LLC/EquipQR/issues/1702) tracks the migration. This inventory records credential types and compatibility checks. Keep the current keys and gateway settings in place for the monitoring release. The environment names alone do not identify the key format.

On December 28, 2026, the public [signing key discovery endpoint](https://supabase.com/docs/guides/auth/jwts) listed one ES256 key for production and one for persistent preview. This observation identifies published verification keys. Confirm active and retiring keys in Auth before a signing change. Check API key consumers separately.

## Callers and rollback

Caller and environment | Receiver and current credential | Suggested owner | Compatibility check and rollback
--- | --- | --- | ---
`src/integrations/supabase/client.ts` in preview and production | Auth, Data API, Storage and Realtime use the browser key in `VITE_SUPABASE_ANON_KEY` plus a user session when available. | Web maintainer | Test anonymous QR, sign-in, token refresh, tenant access, signed files and reconnect. Restore the prior public variable and rebuild.
Edge user routes in both projects | `_shared/supabase-clients.ts` supplies `SUPABASE_ANON_KEY` and forwards your session token to Supabase. | API maintainer | Check valid users, sign-out and access from another organization. Restore the previous client configuration.
Privileged Edge clients in both projects | Shared admin and QuickBooks clients, OAuth callback and webhook handlers use `SUPABASE_SERVICE_ROLE_KEY` after the applicable access checks. | API maintainer | Test authorized operations and rejected requests with fixtures. Restore the prior server configuration and receiver together.
`invoke_queue_worker` in Postgres | Vault `service_role_key` enables a full drain. Without it, `paperwork_anon_key` and a single-use database challenge authorize only pending file removals. | Jobs maintainer | Check pending file removals. For full drains, check the heartbeat and both queue ages. Restore the prior scheduler header and receiver.
`_invoke_quickbooks_token_refresh_internal` in Postgres | Vault `service_role_key` bearer to `quickbooks-refresh-tokens`. | Integrations maintainer | Test idle, full and partial refresh with a stub provider. Restore the prior caller and receiver.
`invoke_quickbooks_invoice_status_sync` in Postgres | `quickbooks-sync-invoice-status` accepts the legacy service path. Preview also supports `paperwork_anon_key` for a gateway-verified scheduler with a single-use challenge. | Integrations maintainer | Verify challenge consumption and replay rejection. Keep the prior scheduler path available until a complete cycle succeeds.
`private_evidence.schedule_scan` in Postgres | `sync-private-drive` requires a gateway-verified bearer and an inbox challenge bound to the selected role. Vault uses `service_role_key` first, then `paperwork_anon_key` when the service credential is absent. | Integrations maintainer | Verify dispatch, challenge expiry, role matching and a completed folder check. Restore the prior sender and receiver together.
Queue worker in both projects | The SDK sends a service key and bearer to `pgmq_public`, the expiry function, `send-push-notification` and `process-export-job`. | Jobs maintainer | Run the transport tests and local push retry test. Restore receivers before reverting the sender.
GitHub Actions and Vercel | Deployment sync maps the public variable `SUPABASE_ANON_KEY` to Vite. CI reads `VITE_SUPABASE_ANON_KEY`. The Edge smoke workflow sends the repository `SUPABASE_ANON_KEY` as a bearer to `public-google-maps-key`. Deployment tokens and database passwords serve separate purposes. | Release maintainer | Test `sync-deploy-config`, the browser build and the expected smoke response. Revert the workflow mapping and rebuild.
Local and test tools | Linux stack, cloud setup, seed login, replay, paperwork, documentation media, screenshot upload and Storage scripts use the relevant local or test project keys. | Developer tooling maintainer | Run the local fixture suites and preview access checks. Restore the previous local configuration and restart.
Recovery jobs and external clients | `dev/linux/backup-recovery.py` uses server access for Storage. Better Stack uses a public health URL and separate heartbeat URLs. | Operations maintainer | Verify the backup drill and monitoring separately. Inventory any external scripts and their owners before retiring a key. Restore the affected job configuration if needed.

## Migration checks

At review time the push gateway setting differed between production and preview. Preview requires gateway JWT verification before the shared service-role check. The export receiver requires the exact runtime credential. Keep the gateway enabled wherever a handler relies on it. An API key on its own cannot replace the service bearer in these handlers. Use the [Supabase migration guide](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys) for the later cutover.

Verify the [invoice heartbeat](../how-to/configure-better-stack-monitoring.md#connect-the-three-job-heartbeats) before migration. Require a completed scan, a recorded completion and zero `pending_mirrors`, `events_failed`, `invoices_failed` and `requests_unconfirmed`. An idle scan qualifies. Check a full hourly cycle and a business day before retiring the prior path.

## Code and test locations

The [deployment inventory](./agent-secrets-and-access.md) covers both GitHub environments. The December 28 name check found `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` in both environments. No credential values enter this inventory.

**Browser and shared clients.** Check `src/integrations/supabase/client.ts`, `netlify.toml`, `.env.example`, `dev/ci/sync-deploy-config.mjs` and `dev/ci/check-github-environment-names.mjs`. In `supabase/functions/_shared`, check `supabase-clients.ts`, `service-role-post-preamble.ts`, `service-role-auth.ts` and `quickbooks-function-bootstrap.ts`. Also check the QuickBooks OAuth callback, webhook and invoice sync handlers.

**Developer tooling.** Check `dev/linux/stack.mjs`, `dev/linux/codex-setup.sh`, `dev/cloud-agent-ephemeral-stack.sh`, `dev/cloud-agent/seed-quick-login.mjs`, `dev/verify-preview-access.mjs` and `dev/lib/previewAccessProbe.mjs`. Include `dev/replay`, `dev/paperwork/run-edge.mjs`, `dev/docs-media/workflow.sh`, `dev/ops/local-storage.sh`, `dev/upload-screenshot.ts` and the local recovery utility.

**Verification.** Run `npm run test:edge` for receiver, scheduler challenge and SDK transport checks. Run `npm run verify:push-delivery` against the local stack with disposable push keys. To update the inventory, search tracked files for the variable names and check the three callers in `supabase/current_schema.sql`. Review managed names in `.github/configuration-inventory.yml` and the smoke workflow separately. Never record credential values.
