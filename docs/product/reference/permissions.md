---
title: "Permissions"
description: "The full matrix of what each organization role, team role, and inventory grant can do in EquipQR."
---

# Permissions

EquipQR checks two role tiers. Organization roles are **Owner**, **Admin**, and **Member**. Team roles are **Manager**, **Technician**, **Requestor**, and **Viewer**. A team role applies only inside that team.

In every table on this page, "Yes" means that the role can perform the action, and "No" means that the role cannot.

## Organization management

The following table lists the organization actions for each role:

| Action | Owner | Admin | Member | Manager | Technician | Requestor | Viewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Create an organization | Yes | No | No | No | No | No | No |
| Update organization settings | Yes | Yes | No | No | No | No | No |
| Delete the organization | Yes | No | No | No | No | No | No |
| View organization details | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Switch organizations | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| [Manage rentals, returns, and inspections](../how-to/equipment/rent-and-return-equipment) | Yes | Yes | No | No | No | No | No |
| [Manage transport and delivery receipts](../how-to/equipment/deliver-and-transport-equipment) | Yes | Yes | No | No | No | No | No |
| [Manage equipment financing and liens](../how-to/equipment/track-equipment-financing-and-liens) | Yes | Yes | No | No | No | No | No |
| [Record purchases and sales](../how-to/equipment/acquire-and-sell-equipment) and review costs | Yes | Yes | No | No | No | No | No |
| Review [private documents](../how-to/administration/track-private-documents) and download originals | Yes | Yes | No | No | No | No | No |
| Review private documents for finished paperwork | Yes | No | No | No | No | No | No |

EquipQR has no billing features, so no billing permissions apply.

## Member management

The following table lists the member actions for each role:

| Action | Owner | Admin | Member | Manager | Technician | Requestor | Viewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Invite members | Yes | Yes | No | No | No | No | No |
| Remove members | Yes | Yes | No | No | No | No | No |
| Change member roles | Yes | Yes, with a limit | No | No | No | No | No |
| View People & access in organization settings | Yes | Yes | No | No | No | No | No |
| Resend invitations | Yes | Yes | No | No | No | No | No |

An Admin cannot change the Owner's role and cannot promote a member to Owner.

## Team management

The following table lists the team actions for each role. A Manager can perform a team action only on a team where that person holds the Manager role:

| Action | Owner | Admin | Member | Manager | Technician | Requestor | Viewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Create teams | Yes | Yes | No | No | No | No | No |
| Delete teams | Yes | Yes | No | No | No | No | No |
| Update team settings | Yes | Yes | No | No | No | No | No |
| Add team members | Yes | Yes | No | Own team only | No | No | No |
| Remove team members | Yes | Yes | No | Own team only | No | No | No |
| View teams | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Assign work orders | Yes | Yes | No | Own team only | No | No | No |

## Equipment management

The following table lists the equipment actions for each role:

| Action | Owner | Admin | Member | Manager | Technician | Requestor | Viewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Create equipment | Yes | Yes | No | Own team only | Own team only | No | No |
| Update equipment | Yes | Yes | No | Yes | Status and maintenance records only | No | No |
| Delete equipment | Yes | Yes | No | Yes | No | No | No |
| View equipment | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Generate QR codes | Yes | Yes | No | Yes | Yes | No | No |
| Scan QR codes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Update custom attributes | Yes | Yes | No | Yes | Status and maintenance records only | No | No |

Only an Owner or Admin can create equipment without a team assignment.

## Work order management

The following table lists the work order actions for each role:

| Action | Owner | Admin | Member | Manager | Technician | Requestor | Viewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Create work orders | Yes | Yes | Yes | Yes | Yes | Yes | No |
| Update work order status | Yes | Yes | No | Yes | Assigned work orders only | No | No |
| Assign work orders | Yes | Yes | No | Yes | No | No | No |
| Delete work orders | Yes | Yes | No | Yes | No | No | No |
| View work orders | Yes | Yes | Relevant work orders only | Yes | Relevant work orders only | Relevant work orders only | Relevant work orders only |
| Complete work orders | Yes | Yes | No | Yes | Assigned work orders only | No | No |
| Cancel work orders | Yes | Yes | No | Yes | No | No | No |
| [Follow up on unpaid invoices](../how-to/work-orders/follow-up-on-invoices) | Yes | Yes | No | No | No | No | No |
| [Review completed work and invoices](../how-to/work-orders/review-completed-work) | Yes | Yes | No | No | No | No | No |
| Reopen a completed or cancelled work order | Yes | Yes | No | No | No | No | No |
| Revert a completed PM checklist | Yes | Yes | No | No | No | No | No |

A relevant work order is one that the person created, one assigned to the person, or one that belongs to the person's team. A work order always belongs to the team of its equipment.

The two revert actions behave as follows:

- **Revert PM** reopens a completed preventative maintenance (PM) checklist for editing. On a completed work order, the action also returns the work order to the **Accepted** status.
- **Reopen work order** reopens a completed or cancelled work order and leaves the PM checklist unchanged.

### Finished paperwork

Only owners can enable this workflow and choose employees, teams, approved rates, stock units, and a reviewer. Employees with access can save drafts for their assigned teams. The owner can let an employee add missing equipment, record stock use, or create unsent invoices for a verified customer. Each action has its own permission.

An employee with stock permission can correct a held issue by recording a reason. The stock history retains the original issue and its reversal.

These permissions apply only to finished paperwork. The employee does not gain access to connection settings or other teams.

## Inventory and cost visibility

Inventory access comes from two grants, not from a role: **Parts Manager** and **Parts Consumer**. Owners and Admins have inventory access by default. Only an Owner or Admin can give or remove a grant, from the **Parts Access** panel on the **Inventory** page or for each member under **Organization**, then **Members**.

Work order costs are internal data. Costs include parts, unit prices, labor hours, and labor rates. Requestors, Viewers, and members without a team role see no parts, stock levels, prices, or labor anywhere in EquipQR.

The following table lists inventory and cost access. The Manager and Technician columns mean the team roles on the work order's team:

| Data or action | Owner | Admin | Parts Manager | Parts Consumer | Manager | Technician | Requestor | Viewer | Member without a grant |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| View inventory, Part Lookup, and alternates | Yes | Yes | Yes | Yes | No | No | No | No | No |
| Create, edit, and adjust inventory | Yes | Yes | Yes | No | No | No | No | No | No |
| See the **Parts** tab on equipment | Yes | Yes | Yes | Yes | No | No | No | No | No |
| Consume parts on a work order | Yes | Yes | Yes | With a limit | No | No | No | No | No |
| View work order cost line items | Yes | Yes | No | No | Yes | Yes | No | No | No |
| See cost subtotals on work order cards and dashboards | Yes | Yes | No | No | Yes | Yes | No | No | No |
| See labor hours on notes and estimated hours | Yes | Yes | No | No | Yes | Yes | No | No | No |

The following rules refine the table:

- A Parts Consumer can consume or restore parts on assigned work orders. They can also do so as a Manager or Technician on the work order's team.
- An inventory grant never adds cost visibility. To see costs, a Parts Manager or Parts Consumer also needs a Manager or Technician role on the team, or an Owner or Admin role.
- The customer-safe Service Report PDF never includes costs or labor.
- Only an Owner or Admin can run a bulk export.

## Audit log

Only Owners and Admins can read the audit log, under **Organization**, then **Audit Log**. The following rules apply:

- Audit entries never appear on work order pages or inventory pages.
- Data exports never include audit entries. The audit log has its own CSV and JSON export.
- Every audit export notifies the organization's admins.

## EquipQR support access

EquipQR has no platform-wide administrator. EquipQR support staff reach your organization's data only through a time-limited grant from your organization's Owner.

The following table describes the grant:

| Property | Value |
| --- | --- |
| Who grants access | The organization Owner. |
| Where | **Organization settings**, then **EquipQR Support access**, or the checkbox in **Report an Issue**. |
| Duration from settings | 24 hours, 72 hours, or 7 days. The default is 72 hours. |
| Duration from **Report an Issue** | 72 hours. |
| A second grant during live access | Extends the access to the later expiry. |
| Revocation | The Owner can revoke at any time, from the settings card or from the banner. |
| Visibility | Every member sees a banner while access is live. |

Support staff with a live grant can work with operational data. The following table lists the limits:

| Area | Available to support staff |
| --- | --- |
| Equipment, work orders, PM, teams, inventory, notes, customers, scans, and team files | Yes, until the grant expires |
| Private document register, review notes, and original files | No |
| Member invitations, removals, and role changes | No |
| Team membership changes | No |
| Organization settings, ownership transfer, and organization deletion | No |
| QuickBooks and Google Workspace credentials | No |
| Audit log and data subject requests | No |
| Bulk exports | No |
| Public QR link management for check-ins and quick forms | No |

Support staff do not count toward your member count.

## Data subject request cockpit

Only Owners and Admins can use the data subject request (DSR) cockpit. The following table lists the capabilities:

| Capability | Owner | Admin | Member |
| --- | --- | --- | --- |
| View the DSR queue | Yes | Yes | No |
| Open a DSR case | Yes | Yes | No |
| Verify, deny, extend, or complete a request | Yes | Yes | No |
| Request or retry an evidence export | Yes | Yes | No |
| Resend a notice to the requester | Yes | Yes | No |

EquipQR scopes every DSR case to one organization. A request for a case in another organization returns a "not found" error.

## Related pages

The following pages explain the roles behind this matrix:

- [Role overview](../concepts/role-overview): the two role tiers in plain language.
- [Organization roles](./organization-roles): what Owners, Admins, and Members can do.
- [Team role matrix](./team-role-matrix): what each team role can do.
- [Delegate inventory with Parts Access](../how-to/inventory/set-up-parts-access): give or remove an inventory grant.
