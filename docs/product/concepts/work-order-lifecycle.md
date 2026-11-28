---
title: "Work order lifecycle"
description: "The statuses that a work order moves through and the roles that can change each status."
lastReviewed: 2026-07-04
personas: ["manager","admin","owner","technician"]
---

# Work order lifecycle

**For:** Manager, Admin, Owner, Technician  
**Last reviewed:** 2026-07-04

Every work order moves through the same lifecycle. The detail page shows buttons only for the valid next statuses. EquipQR enforces the same permission rules in the interface and in the database.

## Statuses

A work order holds one of the following statuses:

| Status | Meaning |
| --- | --- |
| **Submitted** | Someone created the work order, and no one has reviewed the request yet. |
| **Accepted** | A manager reviewed the work order and approved the work for scheduling. |
| **Assigned** | A manager gave the work order to a specific technician. |
| **In Progress** | The technician started the work. |
| **On Hold** | The work paused, for example to wait on parts, the customer, or access. |
| **Completed** | The technician finished and documented the work. |
| **Cancelled** | The team no longer needs the work. No further status follows. |

## Who can change a status

Each transition needs one of the roles in the following table. "Manager or higher" means a team Manager, an organization Admin, or the organization Owner:

| Transition | Allowed roles |
| --- | --- |
| Submitted → Accepted | Manager, Admin, Owner |
| Accepted → Assigned | Manager, Admin, Owner |
| Assigned → In Progress | Manager or higher, or the assigned Technician |
| In Progress → Completed | Manager or higher, or the assigned Technician |
| Any status → On Hold | Manager or higher, or the assigned Technician |
| Any status → Cancelled | Manager, Admin, Owner |

## Completed versus cancelled

A **Completed** work order records a completion date. Reports and overdue calculations depend on that date. A **Cancelled** work order stays in history and does not count as finished work.

## Equipment location on a work order

When a work order links to equipment, the detail page shows the location source menu and the small map from the equipment record. A dispatcher previews the effective, team, equipment, and scan location sources before sending a technician.

![The location map on a work order](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/09-work-order-location-map.png)

On a phone, the map appears after you expand **Equipment Details**.

## Related pages

The following pages cover the tasks that move a work order through its lifecycle:

- [Triage submitted work requests](../how-to/work-orders/triage-submitted-requests): accept or cancel a request.
- [Assign a work order](../how-to/work-orders/assign-work-order): give a job to a technician.
- [Update work order status](../how-to/field-work/update-work-order-status): change the status from the detail page.
- [Location sources and maps](./location-sources-and-maps): how EquipQR chooses the location that the map shows.
