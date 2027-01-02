---
title: "Export a work order to QuickBooks"
description: "Create an unsent invoice in QuickBooks Online from a completed work order, then review or update it."
lastReviewed: 2026-12-16
personas: ["admin","owner"]
requirement: "Only Owners and Admins (or members granted QuickBooks access) can export. The work order must be completed, and its equipment must be on a team linked to a QuickBooks customer."
---

# Export a work order to QuickBooks

**For:** Admin, Owner  
**Last reviewed:** 2026-12-16

::: info Requires
Only Owners, Admins, and members with QuickBooks access can export. The work order must be **Completed**, and its equipment must belong to a team that links to a QuickBooks customer.
:::

An export creates an unsent invoice in QuickBooks Online from a completed work order. The invoice affects accounting when created. EquipQR does not email it; review the invoice in QuickBooks before sending it to the customer.

<GuidePlayer guide="how-export-work-order-to-quickbooks" />

Use [Review completed work](../work-orders/review-completed-work) to find jobs that still need a review or an invoice. Confirm that someone sent each draft before you close out the job.

## Before you begin

Finalize the work order before you export, because completion locks the notes, images, and costs. Confirm each of the following conditions:

- The **Integrations** page shows QuickBooks as **Connected**.
- The work order status is **Completed**.
- The equipment belongs to a team whose customer account shows **Linked for invoice export**.
- You are an Owner or Admin, or an admin granted you QuickBooks access on the **Members** page.

When one condition fails, the **QuickBooks** option in the **Export** menu stays missing or disabled.

The walkthrough shows how to locate exports before a QuickBooks connection exists. On desktop, the menu may show only downloads and job actions. On a phone, **QuickBooks Setup Required** means you need to finish setup before invoicing.

<GuidePlayer guide="export-desktop" mobile="export-mobile" />

## Create the unsent invoice

To export the work order, complete the following steps:

1. Open the completed work order.
2. In the work order header, open the **Export** menu, and select **QuickBooks**, then **Create New Invoice**. On a phone, tap **Actions**, and find the same actions under **QuickBooks**.
3. Review the invoice details, and enter the dates:

   | Field | What to enter |
   | --- | --- |
   | **Service date** | The date of the work, for each line. |
   | **Invoice date** | The billing date. |
   | **Payment terms** | The terms for this customer, such as Net 30. |
   | **Due date** | The payment deadline. To fill this date from the invoice date and terms, select **Calculate from invoice date and terms**. |

4. Review the subtotal. You can enter a charge for a $0 PM or labor line. A new invoice with a $0 subtotal cannot be exported.
5. To keep the dates without exporting, select **Save dates**. Charges are applied when you export.
6. Confirm the export.

EquipQR leaves each unknown date empty. A work order that you create or complete today does not mean that the service took place today. For example, work performed on August 5 and billed on September 21 under Net 30 has a service date of August 5, an invoice date of September 21, and a due date of October 21.

The **Work order due date** stays a separate scheduling deadline. The export does not change that date.

After the export finishes, the work order header shows an invoice badge with the unpaid balance and the invoice number.

## Review the invoice in QuickBooks

To check and send the invoice, complete the following steps:

1. In the **Export** menu, select **QuickBooks**, then **Open Invoice**. QuickBooks Online opens the invoice.
2. Check the PM charge, labor, parts, customer, tax, and dates. Adjust them in QuickBooks if needed. EquipQR includes the PM charge you confirmed during export.
3. Set the payment options that you want. EquipQR creates each invoice with online payments turned off.
4. Send the invoice from QuickBooks.

After sending, [follow up on unpaid invoices](../work-orders/follow-up-on-invoices) in **Review payments**.

To show service dates next to the service lines, open QuickBooks and select **Manage**, then **Customization**, then **Service date**. The printed column carries the label **Date**. Check your customer view and your printable invoice, because a phone can hide the dates behind the invoice details.

For the field-by-field mapping, see the [QuickBooks invoice mapping](../../reference/quickbooks-invoice-mapping).

## Update the invoice after a change

To update the linked invoice after a work order change, complete the following steps:

1. In the **Export** menu, select **QuickBooks**, then **Update Invoice**.
2. Review the linked invoice. By default, EquipQR preserves the QuickBooks dates, the existing service dates, the quantities, and the prices.
3. To change the invoice date, the terms, or the due date, choose the explicit replacement option.
4. Confirm the update.

When the invoice or the work order changes after you open the review, reload the review before you export.

Update the invoice directly in QuickBooks in the following cases, because EquipQR cannot update the invoice safely:

- An older invoice has no saved line associations.
- The invoice has online payments turned on.

## Related pages

The following pages cover setup, mapping, and a full walkthrough:

- [Connect QuickBooks](./connect-quickbooks): authorize the integration.
- [Map teams to QuickBooks customers](./map-teams-to-quickbooks-customers): link a team to a customer.
- [Complete a PM job and invoice the job in QuickBooks](../../tutorials/invoice-pm-job-in-quickbooks): follow one job from creation to unsent invoice.
- [QuickBooks invoice mapping](../../reference/quickbooks-invoice-mapping): where each work order field appears on the invoice.
