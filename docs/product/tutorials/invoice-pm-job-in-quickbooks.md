---
title: "Complete a PM job and invoice the job in QuickBooks"
description: "Follow one preventative maintenance job from work order creation to an unsent invoice in QuickBooks Online."
lastReviewed: 2026-12-16
personas: ["admin","owner"]
requirement: "Organization Owner or Admin, with QuickBooks connected and the equipment's team linked to a QuickBooks customer."
---

# Complete a PM job and invoice the job in QuickBooks

**For:** Admin, Owner  
**Last reviewed:** 2026-12-16

In this tutorial, you run one preventative maintenance (PM) job from start to finish. You create the work order, complete the PM checklist, record billable costs, complete the work order, and export an unsent invoice to QuickBooks Online.

The walkthroughs below show individual steps in EquipQR. To follow the invoice steps, use a shop connected to QuickBooks and a team linked to the correct customer.

## Before you begin

Prepare the following items:

- An Owner or Admin account in your organization.
- A [connected QuickBooks Online company](../how-to/integrations/connect-quickbooks).
- A piece of equipment on a team that you [linked to a QuickBooks customer](../how-to/integrations/map-teams-to-quickbooks-customers).

## Create the work order with a PM checklist

To create the work order, complete the following steps:

1. Open the equipment record and check for an existing job under **Work Orders** or, on a phone, **Orders**.
2. Choose **Work Order** in the desktop header or **Start Work Order** on a phone.
3. Enter a clear title and description, and assign a technician.
4. In the **PM template** menu below the title, choose the equipment's PM template. The menu starts on the equipment's assigned template when the equipment has one.
5. Create the work order. When the equipment's working hours look out of date, EquipQR asks you to confirm the hours first.

The new work order opens with the PM checklist attached and the customer's contacts in the sidebar.

If you already created the job without a checklist, add one before inspection.

<GuidePlayer guide="how-manage-pm-template-on-work-order-complete" />

## Complete the PM checklist

Record the inspection results in this order:

1. Start the job if it is still assigned. Check that its status is **In Progress**.
2. Work through the checklist sections. When the machine passes inspection, select **Set All to OK** to rate the remaining items in one action.
3. Review the ratings and notes, then select **Complete PM**.

EquipQR keeps the **Complete** action on the work order disabled until you complete the PM.

<GuidePlayer guide="pm" />

## Record the billable costs

The costs that you record become the line items on the invoice. To record the costs, complete the following steps:

1. Select **Add labor**, and enter the billable hours and the hourly rate.
2. Select **Add Cost Item** on desktop or **Add cost** on a phone, and enter each part or material.
3. Check every amount. Completion locks the costs.

<GuidePlayer guide="how-consume-inventory-on-work-order-complete" />

## Complete the work order

To complete the work order, select **Complete**, and confirm. EquipQR locks the notes, images, and costs.

<GuidePlayer guide="close" />

## Export the unsent invoice

To export the invoice, complete the following steps:

1. In the work order header, open **Export** on desktop or **Actions** on a phone, and select **QuickBooks**, then **Create New Invoice**.
2. Enter the service date, the invoice date, the payment terms, and the due date. Enter the PM charge if the invoice would otherwise total $0.
3. Check the amount and confirm the export.

The work order header shows an invoice badge with the unpaid balance and the invoice number.

## Check the invoice in QuickBooks

To check the result, open the **Export** menu, and select **QuickBooks**, then **Open Invoice**. QuickBooks Online opens the invoice with the PM line and any billable labor or parts you recorded.

## What you learned

You took one PM job from a new work order to an unsent invoice. You also saw that EquipQR locks a completed work order and that QuickBooks is where you make final edits and send the invoice.

## Related pages

The following pages cover each stage in more detail:

- [Export a work order to QuickBooks](../how-to/integrations/export-work-order-to-quickbooks): invoice dates, review, and updates.
- [Complete a PM checklist](../how-to/field-work/complete-pm-checklist): flag exceptions on a checklist.
- [QuickBooks invoice mapping](../reference/quickbooks-invoice-mapping): where each work order field appears on the invoice.
