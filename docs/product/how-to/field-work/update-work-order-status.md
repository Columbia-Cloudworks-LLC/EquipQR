---
title: "Update work order status"
description: "Move a work order from Submitted through Accepted, Assigned, and In Progress to Completed."
lastReviewed: 2026-07-06
personas: ["technician","manager"]
---

# Update work order status

**For:** Technician, Manager  
**Last reviewed:** 2026-07-06

A work order's status tells everyone what is happening in the shop. EquipQR shows action buttons only for the valid next statuses, so you cannot skip a status by accident.

## Before you begin

Your role decides which statuses you can set:

| Role | Allowed status changes |
| --- | --- |
| **Manager**, **Admin**, or **Owner** | Any status change on any work order that belongs to the team. |
| **Technician** | **In Progress**, **On Hold**, and **Completed** on work orders assigned to that technician. |
| **Requestor** | None after submission. |

## Change the status

To change the status of a work order, complete the following steps:

1. Open the work order from the work order list, from the equipment record, or from your dashboard.

   ![The work order summary on a phone](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/mobile/02-mobile-work-order-summary.png)

2. Find the status card at the top right. The card shows the current status and the valid next actions, such as **Accept**, **Assign**, **Start Work**, **Put On Hold**, **Complete**, or **Cancel**.

   ![A work order that a manager accepted and assigned to a technician](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/desktop/04-status-accepted-assigned.png)

   ![The Change Status sheet on a phone](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/mobile/03-mobile-status-sheet.png)

3. Select the action that matches the state of the job.

   ![A work order in In Progress status](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/desktop/05-status-in-progress.png)

4. When you finish the work, select **Complete**. EquipQR records the completion date for you.

::: tip Waiting on parts
When you wait on parts, select **Put On Hold** so that EquipQR does not report the job as overdue.
:::

## Related pages

The following pages give more detail about statuses and documentation:

- [Work order lifecycle](../../concepts/work-order-lifecycle): what each status means.
- [Add notes and photos to a work order](./add-notes-and-photos): document the job.
