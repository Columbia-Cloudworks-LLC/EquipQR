# Private issue reports

Signed-in users open **Report an issue** from the dashboard header, profile menu, or Support. The shortcut is Ctrl+Shift+B or Cmd+Shift+B. A short description is the only required input. The dialog shows what the support team receives. **My Reported Issues** shows the receipt and any replies.

## Consent and privacy

The browser prepares a masked screenshot of the viewport in memory before opening the dialog. Attachments are optional. The screenshot hides form fields, media and text outside a small list of interface labels. A replay records up to 30 seconds of control positions, those labels, and clicks. The replay records no audio, video, keystrokes, or raw HTML. You can review and remove either attachment. Closing the dialog, leaving the dashboard, or changing accounts or organizations discards the draft.

The browser and server each limit and redact the report. Standard context includes the page category, app version, build, deployment, verified organization ID, browser family, screen size and trace ID. Optional diagnostics add up to ten error categories, ten failed query categories and thirty recent server audit events for the same user and organization. These events describe actions in the previous 15 minutes. They exclude record contents and personal identifiers. A separate owner choice can grant the named operators 24 hours of support access after the report succeeds.

## Receipt and delivery

The `create-ticket` function verifies your identity. A database transaction serializes submissions per account and saves the ticket, request ID and pending attachments together. Retrying the same request returns its existing receipt. The limit is one new report in a rolling hour across all organizations. Confirmed support operators and designated, confirmed preview fixtures are exempt.

The private `Columbia-Cloudworks-LLC/EquipQR-Support` repository runs `tickets.yml` twice an hour and on manual request. Its GitHub App installation token can write issues in that repository. The `ticket-delivery` function verifies the job identity, private visibility, repository ID, workflow, branch, audience, and preview project. User tokens cannot read the queue. The worker never sends reports to the public repository.

The worker uploads attachments to the private `ticket-evidence` bucket and adds expiring download links to the issue. Anyone with a link can use it until expiry. Keep links private. The worker clears staged files after delivery and removes expired evidence on subsequent runs. Links expire within seven days of submission.

Reports have the labels `user-reported`, `triage`, `branch:preview` and `instance:preview`. The worker checks existing issues for a stable receipt marker before creating one. If GitHub is unavailable, the ticket stays in the queue. A failed job reports the failure without logging customer content.

## Team replies

Closing or reopening a private issue updates its matching ticket. Only a new team comment beginning with `/reply ` reaches the reporter. Internal discussion stays private. The legacy webhook matches the old repository by full issue URL so equal issue numbers cannot cross repositories.

Preview delivery uses the persistent preview database. A production rollout requires a separate trusted delivery configuration and environment labels.
