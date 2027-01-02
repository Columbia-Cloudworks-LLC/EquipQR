# Permission enforcement

This reference lists where EquipQR enforces each permission rule: the database policies, the database functions, the Edge Functions, and the client hooks. For the role-by-role matrix that customers read, see the [permissions reference](../../product/reference/permissions.md).

Update this page and the permissions reference in the same pull request as any change to an access rule.

## Work order team

A work order has no team column. The team of a work order is always the team of its equipment, through `equipment.team_id`.

## Equipment creation

The following rules govern equipment creation:

- Owners and Admins can create equipment for any team in the organization.
- A team Manager or Technician can create equipment only for a team where that person holds the role.
- Only Owners and Admins can create equipment without a team assignment (issue #650).

## Reopen and revert actions

Only organization Owners and Admins can run the two revert actions. Both actions check `is_org_admin`:

| Action | Effect |
| --- | --- |
| **Revert PM** | Reopens a completed preventative maintenance (PM) checklist. On a completed work order, the same action also sets the work order status to `accepted`, so that the checklist becomes editable. |
| **Reopen work order** | Reopens a completed or cancelled work order and leaves the PM unchanged. |

## Inventory and cost visibility

Two explicit grants control inventory access: Parts Manager and Parts Consumer. The grants are not values of `organization_members.role`. Owners and Admins have access by default.

Requestors, Viewers, and members without a grant must see no evidence of parts, stock levels, pricing, or labor anywhere in the application. Internal costing and final pricing belong to the QuickBooks invoicing phase.

### Enforcement layers

Three layers enforce inventory and cost visibility:

| Layer | Mechanism |
| --- | --- |
| Row Level Security (RLS) | The `work_order_costs` policies call `can_access_work_order_costs(work_order_id, user_id)`. The function allows an organization Owner or Admin, the work order assignee, and a team owner, Manager, or Technician on the work order's team. The inventory tables call `can_access_inventory` and `can_manage_inventory`. |
| Application | `useCanViewWorkOrderCosts()` gates every interface element that shows costs: the costs section, card subtotals, cost dashboard widgets, and labor hours on notes. `useInventoryAccess()` gates every inventory element: routes, the sidebar, the equipment **Parts** tab, the work order part picker, and the dashboard floating action button. |
| Exports | The customer-safe Service Report PDF never includes costs or labor for a non-admin audience. The Edge Function check `verifyOrgAdmin` limits bulk exports to organization admins. |

### Grant rules

The following rules apply to the two grants:

- A Parts Consumer can consume or restore inventory only through a work order where the same person holds operational cost access. Operational cost access means a team owner, Manager, or Technician role on the work order's team, or the assignee role on the work order. The `adjust_inventory_quantity` remote procedure call (RPC) enforces the rule on the server.
- An inventory grant never expands work order cost visibility. A grant holder sees costs only with an operational team role or an organization Owner or Admin role.
- Only Owners and Admins can give or revoke a grant.
- A rollout runs no backfill. EquipQR denies inventory access to every plain active member until an admin gives that member a grant.
- Route guards and navigation must block direct URLs, not only hide the sidebar links.

### Inventory list metadata

`get_inventory_list_metadata` returns the health summary aggregates in one bounded SQL query.

### Part storage locations

The organization stores the default in the `inventory_default_location_*` fields. Each item stores its own structured location, and `inventoryLocationUtils.ts` resolves the result. An item override beats the organization default. A scan of a part QR code never captures a storage location.

## Audit log

EquipQR restricts the organization audit log to Owners and Admins at every layer:

| Layer | Mechanism |
| --- | --- |
| Page | The page sits under **Organization**, then **Audit Log**, behind a role guard in the page. |
| RLS | The `audit_log` `SELECT` policy requires an active Owner or Admin membership. |
| RPC | `get_audit_log_timeline` checks `is_org_admin` again. |

Audit entries never appear on operational pages, such as the work order and inventory detail pages. Data exports never include audit entries. The dedicated audit CSV and JSON export path notifies admins on every export (issue #1122).

## Support access

EquipQR has no platform-wide admin. EquipQR staff, called operators, reach a customer's data only through a time-limited grant from that organization's Owner. The `DFY_OPERATOR_USER_IDS` Edge secret lists the operators by user ID.

### Grant storage

Each operator receives an `organization_members` row with the following values:

| Column | Value |
| --- | --- |
| `role` | `admin` |
| `status` | `support` |
| `access_source` | `support` |
| `support_grant_id` | The ID of the grant |

Support rows do not count toward `member_count`, billing, or Google Workspace reconciliation, because each of those features filters on `status = 'active'` or on `access_source`.

### Grant lifecycle

The following rules govern the lifecycle of a grant:

- **Write path.** Only `grant_support_access` can write a support row. A guard trigger blocks every other insert and update, so neither an admin nor the operator can make the access permanent.
- **Extension.** A second grant during live access extends the grant to the later of the current expiry and the requested expiry.
- **Expiry check.** Every helper that accepts support access calls `support_grant_is_live()` at the time of the access check. A restrictive RLS policy hides expired support rows from direct queries.
- **Cleanup.** The hourly `cleanup_expired_support_access` job removes only the rows whose access already ended.
- **Operator removal.** When a deployment configuration sync shortens or clears `DFY_OPERATOR_USER_IDS`, `reconcile_support_operators` removes the live support rows of each removed operator across all organizations. The function also closes any grant that has no remaining operators.

### Paths that accept support access

The following paths accept a live support row until the grant expires:

- The membership helpers `is_org_member`, `is_org_operational_admin`, `is_organization_member`, `user_is_org_member`, `check_org_access_secure`, `check_org_access_direct`, `get_user_organizations`, `get_user_org_role_secure`, `get_user_org_role_direct`, and `get_user_organization_membership`.
- The inventory helpers `can_access_inventory` and `can_manage_inventory`.
- The operational RLS policies and RPCs that call those helpers: equipment, work orders, PM, teams, `team_members` `SELECT`, inventory, notes, customers, scans, and storage.
- The client organization list in `sessionDataService` and `SimpleOrganizationProvider`. The list reads `status in ('active', 'support')`, and RLS hides the expired rows.

### Paths that reject support access

The following paths reject a support row:

- The admin helpers `is_org_admin`, `is_organization_admin`, and `user_is_org_admin`, which guard member insert, update, and delete.
- The `team_members` write policies `team_members_admin_insert`, `team_members_admin_update`, and `team_members_admin_delete`.
- Organization settings and billing updates, through `orgs_update_admins`.
- The public QR bearer token secrets and their management: `operator_checkin_token_secrets`, `quick_form_token_secrets`, `create_operator_checkin_assignment`, `rotate_operator_checkin_token`, `create_quick_form`, and `rotate_quick_form_token`.
- `organization_invitations`, through a guard trigger.
- `revoke_provisioned_member`, which handles pending staff.
- The audit log RPC `get_audit_log_timeline`.
- The bulk export RPCs `enqueue_export_job`, `export_equipment_csv_rows`, and `export_work_orders_csv_rows`.
- Ownership transfer and organization deletion.
- `can_user_manage_quickbooks`, and the QuickBooks and Google Workspace credentials.
- The audit log and data subject requests.
- Every RLS policy that queries `organization_members` directly with `status = 'active'`.
- The Edge Function membership helpers `requireOrgMembership`, `requireOrgAdmin`, `verifyOrgMembership`, `verifyOrgAdmin`, and `qbo-work-order-gate`. Each helper tests `status = 'active'`.

## Data subject request cockpit

The data subject request (DSR) cockpit is in phase one. The following table lists the routes and the actions:

| Capability | Route or action | Owner | Admin | Member |
| --- | --- | --- | --- | --- |
| View the DSR queue | `/dashboard/dsr` | Yes | Yes | No |
| Open a DSR case | `/dashboard/dsr/:requestId` | Yes | Yes | No |
| Apply a lifecycle action | `verify`, `deny`, `extend`, `complete` | Yes | Yes | No |
| Trigger an evidence export | `request_export`, `retry_export` | Yes | Yes | No |
| Resend a consumer notice | `resend_notice` | Yes | Yes | No |

### Tenant isolation

The following rules isolate DSR cases between organizations:

- `dsr_requests.organization_id` scopes every DSR case.
- Both the Edge Function boundary and the database policy boundary enforce the access checks.
- A request outside the actor's organization returns `404`, which masks whether the case exists.
- A role denial inside the same organization returns `403`.

### Defaults

The following defaults apply in phase one:

- EquipQR denies Members by default.
- This release turns on no non-admin operator role.
- A future role expansion must update this page, the RLS policies, and the Edge Function checks in the same pull request.

## Billing

EquipQR removed its billing capabilities in January 2025. No billing surface needs a permission check. The historical billing tables, such as `billing_events` and `organization_subscriptions`, remain for auditability only, and the interface does not expose them.
