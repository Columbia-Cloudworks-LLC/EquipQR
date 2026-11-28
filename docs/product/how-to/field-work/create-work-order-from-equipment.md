---
title: "Create a work order from equipment"
description: "Start a work order from an equipment record so that EquipQR links the job to the correct machine and team."
lastReviewed: 2026-07-06
personas: ["technician","manager"]
requirement: "Must be a Manager or Technician on the team that owns the equipment."
---

# Create a work order from equipment

**For:** Technician, Manager  
**Last reviewed:** 2026-07-06

::: info Requires
Must be a Manager or Technician on the team that owns the equipment.
:::

When you start a work order from an equipment record, EquipQR selects the equipment for you and locks the selection. The work order then belongs to the team that owns the equipment.

## Create the work order

To create a work order from an equipment record, complete the following steps:

1. Open the equipment record. Scan the QR code, or select the machine in the **Equipment** list.
2. To see the job history, select the **Work Orders** tab.
3. Select **Create Work Order**. When the equipment has no work orders, the button reads **Create First Work Order**.

   ![The Create Work Order dialog with a PM checklist selected](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/desktop/02-create-work-order-dialog.png)

4. Fill in the following fields:

   | Field | What to enter |
   | --- | --- |
   | **Title** | A descriptive summary, such as "Hydraulic leak on left cylinder". |
   | **Priority** | **Low**, **Medium**, **High**, or **Critical**, based on the safety and downtime impact. |
   | **Description** | What you observed, what work you need, and any access notes. |

5. Select **Create Work Order**.

EquipQR adds the work order to the team queue with the **Submitted** status.

![The new work order detail page in Submitted status](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/desktop/03-work-order-created-submitted.png)

![The work order summary on a phone](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/mobile/02-mobile-work-order-summary.png)

::: tip Add a PM checklist later
You can attach a preventative maintenance (PM) checklist to any active work order after you create the work order. See [Manage a PM template on an active work order](../work-orders/manage-pm-template-on-work-order).
:::

## Related pages

The following pages cover the next tasks on a work order:

- [Manage a PM template on an active work order](../work-orders/manage-pm-template-on-work-order): add, change, or remove a PM checklist.
- [Update work order status](./update-work-order-status): move the job through its lifecycle.
- [Add notes and photos to a work order](./add-notes-and-photos): document the job.
