---
title: "Workflows"
description: "Work order statuses, allowed transitions, creation methods, and image upload limits."
lastReviewed: 2026-12-16
---

# Workflows

This reference lists the rules that govern a work order: its statuses, the allowed transitions, the ways to create one, and the image upload limits. For step-by-step instructions, see the [Help Center](../index.md).

## Work order statuses

A work order holds one of seven statuses:

| Status | Meaning | Final |
| --- | --- | --- |
| **Submitted** | The first status of every new work order. | No |
| **Accepted** | A manager reviewed the work order and approved the work for scheduling. | No |
| **Assigned** | A manager gave the work order to a specific technician. | No |
| **In Progress** | The technician started the work. | No |
| **On Hold** | The work paused, for example to wait on parts, the customer, or access. | No |
| **Completed** | The work is complete. EquipQR records the completion date at this transition. | Yes |
| **Cancelled** | The team no longer needs the work. EquipQR records no completion date. | Yes |

## Status transitions

The following table lists each allowed transition and the roles that can perform the transition:

| Current status | Next statuses | Allowed roles |
| --- | --- | --- |
| Submitted | Accepted, Cancelled | Manager, Admin, Owner |
| Accepted | Assigned, Cancelled | Manager, Admin, Owner |
| Assigned | In Progress, On Hold, Cancelled | Manager, Admin, Owner, assigned Technician |
| In Progress | Completed, On Hold, Cancelled | Manager, Admin, Owner, assigned Technician |
| On Hold | In Progress, Cancelled | Manager, Admin, Owner, assigned Technician |
| Completed | None | None |
| Cancelled | None | None |

Only a Manager, an Admin, or the Owner can cancel a work order. The work order detail page shows a button only for a valid next status.

An Owner or Admin can reopen a **Completed** or **Cancelled** work order. See the [permissions reference](./permissions.md#work-order-management).

## Work order access by role

The following table summarizes what each role can do with work orders. The [permissions reference](./permissions.md) holds the full matrix:

| Role | Tier | Work order capabilities |
| --- | --- | --- |
| Owner | Organization | Creates, views, edits, deletes, assigns, and changes the status of any work order. |
| Admin | Organization | Has the same work order capabilities as the Owner. |
| Member | Organization | Creates work orders. Views the work orders that the member created, the member's assigned work orders, and the work orders of the member's teams. |
| Manager | Team | Creates, assigns, and changes the status of the team's work orders. Views every work order of the team. |
| Technician | Team | Creates work orders. Updates the status of assigned work orders and completes those work orders. Cannot assign. |
| Requestor | Team | Creates work orders as requests. Reads the team's work orders. |
| Viewer | Team | Reads the team's work orders. Cannot create or change a work order. |

## Ways to create a work order

EquipQR offers three ways to create a work order. Every new work order starts in the **Submitted** status:

| Method | Starting point | Behavior |
| --- | --- | --- |
| Direct creation | The **Work Orders** page, then **Create Work Order** on desktop or **Orders**, then **New order** on a phone | The form requires a title, a description, and the equipment. Priority, assignee, due date, and estimated hours are optional. |
| From equipment | **Work Order** in the equipment header or **Start Work Order** on a phone`/dashboard/equipment/:equipmentId` | The form opens with the equipment already selected and locked. |
| From a QR scan | A phone camera scan of an equipment QR code | The scan opens `/qr/equipment/{id}`. EquipQR checks the sign-in and the organization, then opens the record, where the person creates the work order. |

A QR code can also open an inventory item, at `/qr/inventory/{id}`, or a work order, at `/qr/work-order/{id}`.

## Work order assignment

The following rules govern assignment:

- An Owner, an Admin, or a team Manager can assign a work order.
- The work order appears in the assignee's **My Work Orders** view.
- The assignee can change the status of the work order.
- A work order always belongs to the team of its equipment.

## Image upload limits

The following limits apply to images on work order notes and equipment notes:

| Limit | Value |
| --- | --- |
| Formats | JPG, PNG, GIF, and WebP |
| File size | Up to 10 MB per file |
| Images per note | Up to 10 |

Each image on a work order note also appears on the equipment's **Images** tab. EquipQR records the person who uploaded each image.

## Related pages

The following pages cover the matrix and the tasks behind these rules:

- [Permissions](./permissions.md): the full role and permission matrix.
- [Work order lifecycle](../concepts/work-order-lifecycle.md): what each status means in practice.
- [Add notes and photos to a work order](../how-to/field-work/add-notes-and-photos.md): upload images on a job.
- [QuickBooks integration](../concepts/quickbooks-integration.md): invoice a completed work order.
