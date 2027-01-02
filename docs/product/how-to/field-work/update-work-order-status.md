---
title: "Update work order status"
description: "Move a work order from Submitted through Accepted, Assigned, and In Progress to Completed."
lastReviewed: 2026-12-16
personas: ["technician","manager"]
---

# Update work order status

**For:** Technician, Manager  
**Last reviewed:** 2026-12-16

A work order's status tells everyone what is happening in the shop. EquipQR shows action buttons only for the valid next statuses, so you cannot skip a status by accident.

<GuidePlayer guide="how-update-work-order-status-complete" />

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
2. Select the status on your phone or find the status card on desktop. The card shows the current status and the valid next actions, such as **Accept**, **Assign**, **Start Work**, **Put On Hold**, **Complete**, or **Cancel**.
3. Select the action that matches the state of the job.
4. When you finish the work, complete any required PM checklist. Select **Complete** or tap **Complete work order** on your phone.
5. Check your hours, costs, notes and photos. To make changes, select **Go Back**. Otherwise, select **Mark as Complete**.

Confirm that the status shows **Completed**. You must reopen a completed job to add notes or photos.

<GuidePlayer guide="close" />

Owners and admins can [review completed work and invoices](../work-orders/review-completed-work) after you finish. Completing a job leaves billing to the office.

::: tip Waiting on parts
When you wait on parts, select **Put On Hold** to show why the job has paused.
:::

## When work spans multiple shifts

After 24 hours in **In Progress**, the office can [check with the technician](../work-orders/review-progress). Work stays open until someone changes the status. Add a note about what remains so the next shift can pick up the job.

## Related pages

The following pages give more detail about statuses and documentation:

- [Work order lifecycle](../../concepts/work-order-lifecycle): what each status means.
- [Add notes and photos to a work order](./add-notes-and-photos): document the job.
