# EquipQR documentation

This page maps every documentation page in the repository. Each page serves one audience and has one document type, and the folder path states both.

## How the documentation is organized

Each audience has one home folder. The home folder decides whether a page ships to the public documentation site at `equipqr.info`:

| Home | Audience | Published |
| --- | --- | --- |
| `product/` | Customers, technicians, and organization admins | Yes |
| `engineering/` | Developers and reviewers | No |
| `operations/` | Maintainers and operators | No |

Each home folder groups its pages by document type:

| Folder | Type | Purpose |
| --- | --- | --- |
| `tutorials/` | Tutorial | Teaches a newcomer through one guided exercise. |
| `how-to/` | How-to guide | Gives the steps for one task. |
| `concepts/` | Concept | Explains how and why a part of the system works. |
| `reference/` | Reference | States facts for lookup. |

The [documentation style guide](./engineering/reference/documentation-style-guide.md) sets the writing rules. Vale enforces the rules through `npm run lint:prose`.

Agents start from the root `AGENTS.md` file, which links to the pages in this tree and does not repeat their content.

## Product documentation

Product pages ship to `equipqr.info`. Start from the [Help Center](./product/index.md).

### Product tutorials

The following tutorials teach EquipQR through a guided exercise:

- [Complete a PM job and invoice the job in QuickBooks](./product/tutorials/invoice-pm-job-in-quickbooks.md)
- [Take the navigation tour](./product/tutorials/navigation-tour.md)
- [Upload images as a technician](./product/tutorials/upload-images-as-a-technician.md)

### Product how-to guides

The following guides give the steps for one task each:

- [Accept an invitation](./product/how-to/account/accept-an-invitation.md)
- [Change your personal settings](./product/how-to/account/change-personal-settings.md)
- [Delete your account](./product/how-to/account/delete-your-account.md)
- [Manage notifications](./product/how-to/account/manage-notifications.md)
- [Set up two-factor authentication](./product/how-to/account/set-up-two-factor-authentication.md)
- [Change organization settings](./product/how-to/administration/change-organization-settings.md)
- [Grant EquipQR Support access](./product/how-to/administration/grant-equipqr-support-access.md)
- [Set up Daily Operator Check-Ins](./product/how-to/administration/set-up-operator-daily-check-ins.md)
- [Set up Quick Forms](./product/how-to/administration/set-up-quick-forms.md)
- [Add a piece of equipment](./product/how-to/equipment/add-equipment.md)
- [Apply a PM template to equipment](./product/how-to/equipment/apply-pm-template-to-equipment.md)
- [Bulk edit equipment](./product/how-to/equipment/bulk-edit-equipment.md)
- [Generate and print an equipment QR code](./product/how-to/equipment/print-equipment-qr.md)
- [Set the equipment display image](./product/how-to/equipment/set-equipment-display-image.md)
- [Use the fleet map](./product/how-to/equipment/use-fleet-map.md)
- [Add notes and photos to a work order](./product/how-to/field-work/add-notes-and-photos.md)
- [Complete a PM checklist](./product/how-to/field-work/complete-pm-checklist.md)
- [Consume inventory parts on a work order](./product/how-to/field-work/consume-inventory-on-work-order.md)
- [Create a work order from equipment](./product/how-to/field-work/create-work-order-from-equipment.md)
- [Scan an equipment QR code from your phone](./product/how-to/field-work/scan-equipment-qr.md)
- [Update work order status](./product/how-to/field-work/update-work-order-status.md)
- [Use mobile quick actions](./product/how-to/field-work/use-mobile-quick-actions.md)
- [Work without a signal](./product/how-to/field-work/work-without-a-signal.md)
- [Invite your team](./product/how-to/get-started/invite-team-members.md)
- [Connect Google Workspace](./product/how-to/integrations/connect-google-workspace.md)
- [Connect QuickBooks](./product/how-to/integrations/connect-quickbooks.md)
- [Export a work order to QuickBooks](./product/how-to/integrations/export-work-order-to-quickbooks.md)
- [Map teams to QuickBooks customers](./product/how-to/integrations/map-teams-to-quickbooks-customers.md)
- [Add an inventory item](./product/how-to/inventory/add-inventory-item.md)
- [Adjust inventory quantity](./product/how-to/inventory/adjust-inventory-quantity.md)
- [Bulk edit inventory](./product/how-to/inventory/bulk-edit-inventory.md)
- [Find a part with Part Lookup](./product/how-to/inventory/look-up-parts.md)
- [Manage inventory storage locations](./product/how-to/inventory/manage-storage-locations.md)
- [Create an alternate part group](./product/how-to/inventory/set-up-alternate-part-groups.md)
- [Delegate inventory with Parts Access](./product/how-to/inventory/set-up-parts-access.md)
- [Check system status](./product/how-to/privacy-and-support/check-system-status.md)
- [Process privacy requests](./product/how-to/privacy-and-support/process-privacy-requests.md)
- [Report a bug or issue](./product/how-to/privacy-and-support/report-an-issue.md)
- [Submit a privacy request](./product/how-to/privacy-and-support/submit-privacy-request.md)
- [Track your reported issues](./product/how-to/privacy-and-support/track-reported-issues.md)
- [Use the audit log](./product/how-to/privacy-and-support/use-audit-log.md)
- [Add or remove team members](./product/how-to/teams/add-team-member.md)
- [Choose a dedicated team view](./product/how-to/teams/use-team-views.md)
- [Add follow-up notes to a work order as a Requestor](./product/how-to/work-orders/add-follow-up-notes-as-requestor.md)
- [Assign a work order](./product/how-to/work-orders/assign-work-order.md)
- [Export a work order](./product/how-to/work-orders/export-a-work-order.md)
- [Manage a PM template on an active work order](./product/how-to/work-orders/manage-pm-template-on-work-order.md)
- [Review work order reports](./product/how-to/work-orders/read-reports.md)
- [Submit a work request as a Requestor](./product/how-to/work-orders/submit-request-as-requestor.md)
- [Triage submitted work requests](./product/how-to/work-orders/triage-submitted-requests.md)

### Product concepts

The following pages explain how EquipQR works:

- [Example organization: Apex Repair Services](./product/concepts/example-organization.md)
- [Location sources and maps](./product/concepts/location-sources-and-maps.md)
- [Daily Operator Check-Ins](./product/concepts/operator-daily-check-ins.md)
- [QuickBooks integration](./product/concepts/quickbooks-integration.md)
- [Role overview](./product/concepts/role-overview.md)
- [Teams and roles FAQ](./product/concepts/teams-and-roles-faq.md)
- [Welcome to EquipQR](./product/concepts/welcome-to-equipqr.md)
- [Work order lifecycle](./product/concepts/work-order-lifecycle.md)
- [Working offline](./product/concepts/working-offline.md)

### Product reference

The following pages state facts for lookup:

- [Image upload quick reference](./product/reference/image-upload-quick-reference.md)
- [Organization roles](./product/reference/organization-roles.md)
- [Permissions](./product/reference/permissions.md)
- [Compressor preventative maintenance checklist](./product/reference/pm-templates/compressor-pm-checklist.md)
- [Excavator preventative maintenance checklist](./product/reference/pm-templates/excavator-pm-checklist.md)
- [Forklift preventative maintenance checklist](./product/reference/pm-templates/forklift-pm-checklist.md)
- [PM checklist templates](./product/reference/pm-templates/index.md)
- [Pull trailer preventative maintenance checklist](./product/reference/pm-templates/pull-trailer-pm-checklist.md)
- [Scissor lift preventative maintenance checklist](./product/reference/pm-templates/scissor-lift-pm-checklist.md)
- [Skid steer preventative maintenance checklist](./product/reference/pm-templates/skid-steer-pm-checklist.md)
- [QuickBooks invoice mapping](./product/reference/quickbooks-invoice-mapping.md)
- [Team role matrix](./product/reference/team-role-matrix.md)
- [Workflows](./product/reference/workflows.md)

## Engineering documentation

Engineering pages stay in the repository. New developers start with the [developer onboarding tutorial](./engineering/tutorials/developer-onboarding.md).

### Engineering tutorials

The following tutorial takes a new developer to a running local stack:

- [Developer onboarding guide](./engineering/tutorials/developer-onboarding.md)

### Engineering how-to guides

The following guides give the steps for one development task each:

- [Edge Function RLS audit checklist](./engineering/how-to/audit-edge-function-rls.md)
- [Mobile screen catalog](./engineering/how-to/capture-mobile-screen-catalog.md)
- [Local Supabase development guide](./engineering/how-to/develop-with-local-supabase.md)
- [Cloud agent ephemeral Supabase stack](./engineering/how-to/run-cloud-agent-ephemeral-stack.md)
- [Playwright user regression (local)](./engineering/how-to/run-user-regression-tests.md)
- [Developer setup](./engineering/how-to/set-up-developer-environment.md)
- [Linux development (WSL2 and Codex cloud)](./engineering/how-to/set-up-linux-development.md)
- [Migration squashing guide](./engineering/how-to/squash-migrations.md)
- [Inventory item detail — manual mobile QA](./engineering/how-to/test-inventory-detail-on-mobile.md)
- [Playwright real-auth integrations (Google + QuickBooks)](./engineering/how-to/test-real-auth-integrations.md)
- [EquipQR troubleshooting guide](./engineering/how-to/troubleshoot-local-development.md)
- [Database migrations guide](./engineering/how-to/write-database-migrations.md)

### Engineering concepts

The following pages explain how the system and the development process work:

- [EquipQR architecture documentation](./engineering/concepts/architecture.md)
- [Async export jobs (#1193)](./engineering/concepts/async-export-jobs.md)
- [In-app bug reporting system](./engineering/concepts/bug-reporting.md)
- [EquipQR development lifecycle](./engineering/concepts/development-lifecycle.md)
- [Edge Function authentication patterns](./engineering/concepts/edge-function-auth-patterns.md)
- [Product conventions](./engineering/concepts/product-conventions.md)
- [Stacked pull requests](./engineering/concepts/stacked-pull-requests.md)

### Engineering reference

The following pages state the standards and facts that developers look up:

- [EquipQR API reference](./engineering/reference/api-reference.md)
- [Bash workflow commands](./engineering/reference/bash-workflow-commands.md)
- [Coding standards and UI system guide](./engineering/reference/coding-standards.md)
- [Documentation style guide](./engineering/reference/documentation-style-guide.md)
- [Edge Functions](./engineering/reference/edge-functions.md)
- [Database migration rules - quick reference](./engineering/reference/migration-rules.md)
- [Permission enforcement](./engineering/reference/permission-enforcement.md)
- [Testing guidelines](./engineering/reference/testing-guidelines.md)

## Operations documentation

Operations pages stay in the repository, because the pages name infrastructure and privileged procedures.

### Operations how-to guides

The following runbooks give the steps for one operational task each:

- [URL config external cleanup checklist](./operations/how-to/clean-up-external-url-config.md)
- [Better Stack monitoring & status page](./operations/how-to/configure-better-stack-monitoring.md)
- [Google Workspace (operator / agent)](./operations/how-to/configure-google-workspace-oauth.md)
- [QuickBooks OAuth and environment](./operations/how-to/configure-quickbooks-oauth.md)
- [Supabase branch secrets configuration](./operations/how-to/configure-supabase-branch-secrets.md)
- [Roll out Cloudflare Turnstile](./operations/how-to/turnstile.md)
- [Deployment guide](./operations/how-to/deploy-equipqr.md)
- [Account deletion operator runbook](./operations/how-to/handle-account-deletion.md)
- [Push notification delivery](./operations/how-to/investigate-push-notification-delivery.md)
- [GitHub shortcut (`github.equipqr.app`)](./operations/how-to/maintain-github-shortcut.md)
- [Postgres collation version maintenance](./operations/how-to/maintain-postgres-collation.md)
- [Data Subject Request (DSR) compliance runbook](./operations/how-to/process-data-subject-requests.md)
- [Done-for-you yard provisioning](./operations/how-to/provision-done-for-you-yard.md)
- [Disaster recovery plan](./operations/how-to/recover-from-disaster.md)

### Operations concepts

The following pages explain how deployment and infrastructure work:

- [Observability — audit log routing](./operations/concepts/audit-log-routing.md)
- [Git and deploy (authoritative)](./operations/concepts/git-and-deploy.md)
- [Persistent Supabase branch for `preview.equipqr.app`](./operations/concepts/preview-persistent-branch.md)
- [EquipQR production signup email workflow](./operations/concepts/signup-email-workflow.md)
- [Supabase database branching](./operations/concepts/supabase-branching.md)

### Operations reference

The following pages state policies and facts that operators look up:

- [Access control policy](./operations/reference/access-control-policy.md)
- [Agent secrets and access (EquipQR)](./operations/reference/agent-secrets-and-access.md)
- [CI/CD pipeline documentation](./operations/reference/ci-cd-pipeline.md)
- [Google Cloud admin access — agent IAM posture](./operations/reference/cloud-admin-access.md)
- [Marketing photography](./operations/reference/marketing-photography.md)
- [SECURITY DEFINER RPC authorization audit (issue #762)](./operations/reference/security-definer-rpc-audit.md)
- [SECURITY DEFINER RPC grant inventory](./operations/reference/security-definer-rpc-inventory.md)
- [SECURITY DEFINER RPC grant policy](./operations/reference/security-definer-rpc-policy.md)
- [Supabase key inventory](./operations/reference/supabase-key-inventory.md)

## Records

The following folders hold records of past events and decisions. The style guide does not apply to records, and no one rewrites a record after the fact:

| Folder | Contents |
| --- | --- |
| [`archive/`](./archive/) | Superseded plans, historical fixes, and retired migrations. |
| [`rca/`](./rca/index.md) | Root cause analyses of past incidents. |
| `compliance/` | Compliance audit summaries and questionnaires. |
| `audit-readiness/` | Audit readiness research. |
| `maintenance/` | Records of past performance and security work. |

## Public and internal content

Apply the following rules when you decide where a page belongs:

- Put a page under `product/` only when a customer needs the page.
- Keep infrastructure identifiers out of `product/`. Infrastructure identifiers include organization IDs, project IDs, tenant domains, service account emails, and admin keys.
- Use a placeholder, such as `<GCP_ORG_ID>`, when a public page needs an example identifier.
- Put privileged procedures under `operations/`.

The app's signed-in support page, at `equipqr.app/dashboard/support`, handles issue reports and ticket tracking only. The guides live on `equipqr.info`.

## Sources of truth

Each topic has one authoritative page. Other pages summarize the topic in one line and link to the authoritative page:

| Topic | Authoritative page |
| --- | --- |
| Developer setup | [Developer onboarding](./engineering/tutorials/developer-onboarding.md) |
| Local troubleshooting | [Troubleshoot local development](./engineering/how-to/troubleshoot-local-development.md) |
| Database migrations | [Write database migrations](./engineering/how-to/write-database-migrations.md) |
| Continuous integration and deployment pipeline | [Pipeline reference](./operations/reference/ci-cd-pipeline.md) |
| Deployment | [Deploy EquipQR](./operations/how-to/deploy-equipqr.md) |
| Branching and releases | [Git and deploy](./operations/concepts/git-and-deploy.md) |
| Coding standards | [Coding standards](./engineering/reference/coding-standards.md) |
| Testing | [Testing guidelines](./engineering/reference/testing-guidelines.md) |
| Agent secrets and access tiers | [Agent secrets and access](./operations/reference/agent-secrets-and-access.md) |
| Roles and permissions | [Permissions](./product/reference/permissions.md) and [permission enforcement](./engineering/reference/permission-enforcement.md) |
| Product conventions | [Product conventions](./engineering/concepts/product-conventions.md) |
| Stacked pull requests | [Stacked pull requests](./engineering/concepts/stacked-pull-requests.md) |
| Writing style | [Documentation style guide](./engineering/reference/documentation-style-guide.md) |

## Change the documentation

To add or change a page, complete the following steps:

1. Decide the audience and the document type. The two decisions give you the folder.
2. Edit the authoritative page for the topic. Do not start a second copy.
3. Split content of a second type into its own page, and link the two pages.
4. Add a new product page to the sidebar in `docs/.vitepress/config.ts`.
5. Add a redirect to `docs/vercel.json` when you move or rename a product page.
6. Add the page to this map.
7. Run `npm run lint:prose`, and run `npm run docs:build` for a product page.

### Keep the agent index short

`AGENTS.md` is an index: a product summary and a table of links. When a process changes, update the authoritative page first. Change `AGENTS.md` only to add, remove, or correct a link.

Agent-facing pages do not list file paths, symbols, or line numbers of the current implementation. The changelog, branching, and workflow rules for agents live in `.agents/skills/`.
