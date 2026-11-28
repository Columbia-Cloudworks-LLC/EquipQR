---
title: "Complete a PM job and invoice the job in QuickBooks"
description: "Follow one preventative maintenance job from work order creation to a draft invoice in QuickBooks Online."
lastReviewed: 2026-09-21
personas: ["admin","owner"]
requirement: "Organization Owner or Admin, with QuickBooks connected and the equipment's team linked to a QuickBooks customer."
---

# Complete a PM job and invoice the job in QuickBooks

**For:** Admin, Owner  
**Last reviewed:** 2026-09-21

In this tutorial, you run one preventative maintenance (PM) job from start to finish. You create the work order, complete the PM checklist, record billable costs, complete the work order, and export a draft invoice to QuickBooks Online.

To preview the whole exercise, watch the [desktop walkthrough video](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-demo.mp4).

## Before you begin

Prepare the following items:

- An Owner or Admin account in your organization.
- A [connected QuickBooks Online company](../how-to/integrations/connect-quickbooks).
- A piece of equipment on a team that you [linked to a QuickBooks customer](../how-to/integrations/map-teams-to-quickbooks-customers).

## Create the work order with a PM checklist

To create the work order, complete the following steps:

1. Open the equipment page, and select the **Work Orders** tab.
2. Select **Create Work Order**.
3. Enter a clear title and description, and assign a technician.

   ![The Create Work Order dialog with general information](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-04-create-work-order-general.png)

4. In the **PM template** menu below the title, choose the equipment's PM template. The menu starts on the equipment's assigned template when the equipment has one.

   ![The Create Work Order dialog with a PM template selected below the title](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-05-create-work-order-pm-type.png)

5. Create the work order. When the equipment's working hours look out of date, EquipQR asks you to confirm the hours first.

   ![The working hours confirmation before EquipQR creates the work order](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-06-create-work-order-hours-guard.png)

The new work order opens with the PM checklist attached and the customer's contacts in the sidebar.

![The new work order, assigned, with a PM checklist](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-07-work-order-assigned.png)

## Complete the PM checklist

To complete the checklist, complete the following steps:

1. Select **Start Work**.
2. Work through the checklist sections. When the machine passes inspection, select **Set All to OK** to rate the remaining items in one action.
3. Select **Complete PM**. The button becomes available after you rate every item.

![The PM checklist with every section complete](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-08-pm-checklist-complete.png)

EquipQR keeps the **Complete** action on the work order disabled until you complete the PM.

## Record the billable costs

The costs that you record become the line items on the invoice. To record the costs, complete the following steps:

1. Select **Add labor**, and enter the billable hours and the hourly rate.

   ![The Add labor dialog with hours and an hourly rate](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-09-add-labor-dialog.png)

2. Select **Add Cost Item**, and enter each part or material.

   ![The itemized costs with labor and parts lines](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-10-itemized-costs.png)

3. Check every amount. Completion locks the costs.

## Complete the work order

To complete the work order, select **Complete**, and confirm. EquipQR locks the notes, images, and costs.

![The confirmation dialog that completes the work order](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-11-complete-work-order-confirm.png)

## Export the draft invoice

To export the invoice, complete the following steps:

1. In the work order header, open the **Export** menu, and select **QuickBooks**, then **Create New Invoice**.

   ![The Export menu with the QuickBooks submenu](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-12-export-menu-quickbooks.png)

2. Enter the service date, the invoice date, the payment terms, and the due date.
3. Confirm the export.

The work order header shows an invoice badge with the draft total and the invoice number.

![The work order header with the Invoice Draft badge](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-13-invoice-draft-badge.png)

## Check the draft in QuickBooks

To check the result, open the **Export** menu, and select **QuickBooks**, then **Open Invoice**. QuickBooks Online opens the draft with a labor line, a parts line, and a PM line.

![A draft invoice in QuickBooks with labor and parts lines](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-15-qbo-invoice-top.png)

## What you learned

You took one PM job from a new work order to a draft invoice. You also saw that EquipQR locks a completed work order and that QuickBooks holds the final pricing and delivery.

## Related pages

The following pages cover each stage in more detail:

- [Export a work order to QuickBooks](../how-to/integrations/export-work-order-to-quickbooks): invoice dates, review, and updates.
- [Complete a PM checklist](../how-to/field-work/complete-pm-checklist): flag exceptions on a checklist.
- [QuickBooks invoice mapping](../reference/quickbooks-invoice-mapping): where each work order field appears on the invoice.
