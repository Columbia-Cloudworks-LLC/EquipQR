# Google Workspace (operator / agent)

Maintainer contract for EquipQR Connect. Customer steps live in
[Connect Google Workspace](../../product/how-to/integrations/connect-google-workspace.md).
Secrets and vault items: [agent-secrets-and-access.md](../reference/agent-secrets-and-access.md).
GCP Console IAM: [cloud-admin-access.md](../reference/cloud-admin-access.md).

## OAuth request

Connect must request `openid`, `email`, and `profile` plus directory scopes.
Callback errors validate via `validate_google_workspace_oauth_session`.
URL handlers clear `gw_connected` on `gw_error`.

**Directory sync** on Integrations must not require Drive/Docs/Sheets export
scopes. Gate that path on `admin.directory.user.readonly` only so
directory-only connections stay usable. Incremental consent for export
scopes is documented in [deployment.md](./deploy-equipqr.md) (Google Workspace
Scope Matrix).

## Access contract

The integration enforces the following access rules:

- Claimed domains block self-join.
- Membership needs import or invite.
- Directory sync revokes suspended or removed users.
- Connect and disconnect require org owner or admin.
- Disconnect clears OAuth, cached directory data, and the domain claim.

Use the Columbia Cloudworks Workspace tenant and Google account for GCP
Console OAuth edits on `equipqr-prod`. Validate integration with the real
EquipQR Connect flow. Do not provision parallel Google orgs unless the
maintainer explicitly asks.

When blocked on Google Admin or GCP Console UI, load `Google (Business)`
via `bash dev/e2e/env.sh google-business` before asking the maintainer
to sign in manually.

## Redirect URIs

Local uses **separate** GCP clients for Supabase Auth sign-in vs Google
Workspace Connect. Register `http://localhost:54321` and
`http://127.0.0.1:54321` on each. Set
`GW_OAUTH_REDIRECT_BASE_URL=http://localhost:54321` in
`supabase/functions/.env`, then restart with `bash dev/linux/dev.sh stop` /
`bash dev/linux/dev.sh start`.

Production callbacks use `https://supabase.equipqr.app` (Google console
and Vercel `VITE_SUPABASE_URL`). Keep
`GW_OAUTH_REDIRECT_BASE_URL=https://supabase.equipqr.app` on
the GitHub `production` environment; the production release syncs it to
Supabase (`dev/ci/sync-deploy-config.mjs`).

A derived-URL cleanup is tracked in
[url-config-external-cleanup.md](./clean-up-external-url-config.md).
Do not drop the local or production `GW_OAUTH_REDIRECT_BASE_URL` values
until that cutover is live.

## Verification center and email

Google OAuth Verification Center expects a live
[equipqr.app/privacy-policy](https://equipqr.app/privacy-policy) page
(not `/privacy`). `@equipqr.app` does not forward email.

## Preview client-ID drift

App (`preview` variable `GOOGLE_WORKSPACE_CLIENT_ID`) and edge
(`production` Edge secret of the same name) must match. Check and rotate via
[agent-secrets-and-access.md](../reference/agent-secrets-and-access.md).

## Enable the private document picker

Enable Google Picker API and Google Drive API in the same Google Cloud project as the Workspace web client. Add each application origin to the authorized JavaScript origins for that client.

Set `VITE_GOOGLE_PICKER_APP_ID` to the project number. Set `VITE_GOOGLE_PICKER_API_KEY` to a browser key restricted to Google Picker API and the authorized application origins. For deployment, set the GitHub environment variables `GOOGLE_PICKER_APP_ID` and `GOOGLE_PICKER_API_KEY`. The deploy sync adds the `VITE_` prefix. Rebuild the client. The picker reuses `VITE_GOOGLE_WORKSPACE_CLIENT_ID`. You can select files with a temporary per-file grant.

Deploy `api/document-reader.ts` with the app. The `/document-ocr/` rewrite serves the pinned PDF and OCR resources on demand. The browser processes document contents locally. To verify the deployment, preview a sample PDF and read its dates from a scanned copy.

For folder imports, deploy the inbox migration and the `private-document-drive`, `private-evidence-file` and `sync-private-drive` functions. Keep gateway verification enabled. The scheduler reads `supabase_url` from Vault and prefers `service_role_key`. Preview uses the invoice scheduler’s `paperwork_anon_key` when Vault lacks the service credential. Both paths require a single-use inbox challenge that expires after two minutes. An idle run skips dispatch, so a green cron status alone does not confirm a folder scan. Confirm that the `private-document-inbox` job runs and that the last completed check advances on an opted-in test folder. Each scan updates the file list. Reviewers decide which files to save.
