---
title: "Manage a PM template on an active work order"
description: "Add, change, or remove a preventative maintenance checklist on an open work order."
lastReviewed: 2026-07-04
personas: ["technician","manager","admin","owner"]
requirement: "The work order must still be active (not completed or cancelled)."
---

# Manage a PM template on an active work order

**For:** Technician, Manager, Owner, Admin  
**Last reviewed:** 2026-07-04

::: info Requires
The work order must still be active. You cannot manage the template on a **Completed** or **Cancelled** work order.
:::

You can correct the preventative maintenance (PM) template on a work order without deleting the work order. The photos, notes, costs, and status history stay attached when you change or remove the PM checklist.

## Before you begin

Your role decides whether you can manage PM templates on active work orders:

| Role | Can add, change, or remove a PM checklist |
| --- | --- |
| Owner or Admin | Yes |
| Manager or Technician on the team | Yes |
| Requestor or Viewer | No |

## Add a PM checklist

To add a PM checklist to a work order that has none, complete the following steps:

1. In **Work Orders**, open the active job.
2. Select **Add PM Checklist**.

   ![The dialog that manages the PM checklist](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/work-order-pm/desktop/01-add-pm-dialog.png)

3. Select a template in the **PM template** menu. When the equipment has a default template, you can pick a different template here.
4. Select **Save PM Changes**.

EquipQR creates the PM checklist on the work order.

![The PM checklist section after you attach a template](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/work-order-pm/desktop/02-pm-checklist-after-add.png)

## Change the PM template

::: tip Keep a record first
A template change resets the PM data. To keep a record of completed inspection items, download the PM checklist PDF from the work order before you change the template.
:::

To replace the PM checklist with a different template, complete the following steps:

1. In **Work Orders**, open the active job.
2. Select **Manage PM Template**.
3. Select a different checklist template.
4. Select **Save PM Changes**.

When the current checklist has completed items or PM notes, EquipQR warns you before the reset. EquipQR replaces only the PM checklist. The work order photos and notes remain.

## Remove the PM checklist

To remove the PM checklist, complete the following steps:

1. In **Work Orders**, open the active job.
2. Select **Manage PM Template**.
3. Set **PM template** to **None**, or select the clear control next to the menu.
4. Select **Save PM Changes**.

EquipQR removes the PM section from the work order. The notes, photos, and costs remain.

## Related pages

The following pages cover related tasks and background:

- [Complete a PM checklist](../field-work/complete-pm-checklist): record inspection results.
- [Create a work order from equipment](../field-work/create-work-order-from-equipment): start a job with a PM checklist.
- [Work order lifecycle](../../concepts/work-order-lifecycle): which statuses count as active.
