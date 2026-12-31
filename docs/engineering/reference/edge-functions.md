# Edge Functions

This reference lists every Supabase Edge Function under `supabase/functions/`, with its purpose and its JSON Web Token (JWT) gateway setting. The gateway setting comes from `verify_jwt` in `supabase/config.toml`. For the authorization pattern that each function must follow, see [Edge Function authentication patterns](../concepts/edge-function-auth-patterns.md).

Update this page in the same pull request that adds, removes, or reconfigures a function.

## How to read the gateway column

The **Gateway JWT** column states whether the Supabase gateway rejects a request without a valid JWT:

| Value | Meaning |
| --- | --- |
| Required | `verify_jwt = true`. The gateway rejects a request without a valid JWT. |
| Default | `supabase/config.toml` has no entry for the function, so the platform default applies. The default requires a JWT. |
| Off | `verify_jwt = false`. The gateway passes every request to the function. The function code performs its own check: a session check, a token check, or a signature check. |

A value of "Off" does not mean that the function is public. Read the function's handler to confirm how the function authorizes the caller.

## Work orders and exports

The following functions export work order and report data:

| Function | Gateway JWT | Purpose |
| --- | --- | --- |
| `export-report` | Off | Exports equipment, work orders, inventory, and other data to CSV. Organization admins get every export. Team Requestors and Viewers get a scoped work order CSV only. |
| `export-work-orders-csv` | Off | Generates a CSV download for one or more work orders, with the data model of the Excel internal packet. |
| `export-work-orders-excel` | Off | Generates an Excel workbook with several worksheets for work orders and their related data. |
| `export-work-orders-docx-download` | Off | Builds the internal packet in a temporary Google Doc, exports the packet as DOCX, deletes the temporary file, and returns the download. |
| `export-work-orders-to-google-docs` | Off | Creates an editable Google Doc for one work order packet. |
| `export-work-orders-to-google-sheets` | Required | Creates a Google Sheets spreadsheet with work order data for an organization with a connected Google Workspace. |
| `upload-to-google-drive` | Required | Uploads a file, typically a work order PDF, to Google Drive. |
| `process-export-job` | Required | Processes one message from the `exports` queue. The `queue-worker` function invokes this function. |

## Google Workspace and Google Maps

The following functions integrate with Google services:

| Function | Gateway JWT | Purpose |
| --- | --- | --- |
| `google-workspace-oauth-callback` | Off | Receives the browser redirect from Google at the end of the OAuth flow. |
| `google-workspace-sync-users` | Required | Syncs the Google Workspace directory for member import. |
| `google-risc-receiver` | Off | Receives cross-account protection events from Google and disconnects the affected organizations. |
| `get-google-export-destination` | Off | Reads the organization's Google Drive export destination. |
| `set-google-export-destination` | Off | Saves the organization's Google Drive export destination. |
| `list-google-drive-destinations` | Off | Lists Google Drive folders for the destination picker. |
| `manage-google-drive-destination-folder` | Off | Manages a folder for the Google Drive export destination. |
| `geocode-location` | Required | Geocodes an address with the Google Maps API and caches the result. |
| `places-autocomplete` | Default | Proxies Google Places Autocomplete requests on the server, so that browser referrer restrictions on the Maps key do not block the requests. |
| `public-google-maps-key` | Required | Returns the Google Maps browser key, and the optional map ID, to an authenticated person. |

## QuickBooks Online

The following functions integrate with QuickBooks Online:

| Function | Gateway JWT | Purpose |
| --- | --- | --- |
| `quickbooks-oauth-callback` | Off | Receives the browser redirect from Intuit at the end of the OAuth flow. |
| `quickbooks-refresh-tokens` | Required | Refreshes the stored QuickBooks tokens on a schedule. |
| `quickbooks-search-customers` | Required | Searches the QuickBooks customers for the team mapping picker. |
| `quickbooks-export-invoice` | Required | Creates or updates an unsent invoice from a completed work order. |
| `quickbooks-sync-invoice-status` | Required | Syncs the status of exported invoices from QuickBooks. |
| `quickbooks-webhook-receiver` | Off | Receives Intuit webhook events and records invoice status events. |

## Public QR forms

The following functions serve people without an EquipQR session. Each caller authenticates with a QR token. CAPTCHA and rate limits apply to each submission:

| Function | Gateway JWT | Purpose |
| --- | --- | --- |
| `operator-check-in` | Off | Serves and accepts Daily Operator Check-In forms, with the token of one checklist assignment. |
| `quick-form` | Off | Serves and accepts Quick Forms, with the token of one form. |

## Privacy and accounts

The following functions handle privacy requests, account deletion, and consent records:

| Function | Gateway JWT | Purpose |
| --- | --- | --- |
| `submit-privacy-request` | Off | Accepts a data subject request (DSR) from the public form. A signed-in person can also call the function. |
| `manage-dsr-request` | Off | Serves the organization-scoped DSR admin workflow: lifecycle actions, queue reads, notices, and evidence exports. |
| `delete-account` | Off | Runs self-service account deletion, including the read-only eligibility preview. |
| `record-terms-acceptance` | Required | Records the acceptance of the terms and the privacy policy at signup, with IP address and user agent evidence. |
| `verify-hcaptcha` | Off | Retired. Returns HTTP 410. Each public form verifies its own Turnstile response. |

## Support, provisioning, and tickets

The following functions support EquipQR operators and the in-app ticket system:

| Function | Gateway JWT | Purpose |
| --- | --- | --- |
| `create-ticket` | Off | Creates an in-app bug report ticket and the matching GitHub issue. |
| `github-issue-webhook` | Off | Receives GitHub webhook events and syncs issue status and comments back to the ticket tables. |
| `support-access` | Required | Grants, extends, and revokes the time-limited EquipQR Support access that an organization Owner controls. |
| `dfy-provisioning` | Required | Provisions a done-for-you organization for an EquipQR operator. |

## Notifications and background work

The following functions run background work:

| Function | Gateway JWT | Purpose |
| --- | --- | --- |
| `queue-worker` | Required | Drains exports, notifications and pending file removals with a service credential. With a gateway credential and a single-use cleanup challenge, it processes only queued file removals. |
| `send-push-notification` | Required | Only the service role can send Web Push notifications to a person's registered devices. |
| `send-invitation-email` | Required | Sends an organization invitation email. |
| `healthcheck` | Off | Reports backend and database health to the uptime monitor. |

## Data import and lookup

The following functions import and resolve data:

| Function | Gateway JWT | Purpose |
| --- | --- | --- |
| `import-equipment-csv` | Default | Imports equipment from CSV data. The caller must hold the Owner or Admin role in the organization. |
| `resolve-inventory-scan` | Required | Resolves a scanned ID, stock keeping unit (SKU), or external ID to an inventory item. The search covers the caller's current organization first. |

## Legacy

The following function remains from a removed feature:

| Function | Gateway JWT | Purpose |
| --- | --- | --- |
| `check-subscription` | Default | Belongs to the billing features that EquipQR removed. The function returns HTTP status `410` with the code `billing_retired` for every request. |

## Related pages

The following pages cover the patterns and the operations around these functions:

- [Edge Function authentication patterns](../concepts/edge-function-auth-patterns.md): the required authorization pattern for each kind of function.
- [Audit Edge Function Row Level Security](../how-to/audit-edge-function-rls.md): the review checklist for a function.
- [Permission enforcement](./permission-enforcement.md): where the database and the functions enforce each permission.
- [Configure Supabase branch secrets](../../operations/how-to/configure-supabase-branch-secrets.md): the secrets that each function reads.
