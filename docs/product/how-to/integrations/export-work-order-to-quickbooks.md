---
title: "Export a work order to QuickBooks"
description: "Send a completed work order to QuickBooks Online as a draft invoice, then review or update the draft."
lastReviewed: 2026-09-21
personas: ["admin","owner"]
requirement: "Only Owners and Admins (or members granted QuickBooks access) can export. The work order must be completed, and its equipment must be on a team linked to a QuickBooks customer."
---

# Export a work order to QuickBooks

**For:** Admin, Owner  
**Last reviewed:** 2026-09-21

::: info Requires
Only Owners, Admins, and members with QuickBooks access can export. The work order must be **Completed**, and its equipment must belong to a team that links to a QuickBooks customer.
:::

An export creates a draft invoice in QuickBooks Online from a completed work order. EquipQR never sends the invoice. You review the draft and send the invoice from QuickBooks.

## Before you begin

Finalize the work order before you export, because completion locks the notes, images, and costs. Confirm each of the following conditions:

- The **Integrations** page shows QuickBooks as **Connected**.
- The work order status is **Completed**.
- The equipment belongs to a team whose customer account shows **Linked for invoice export**.
- You are an Owner or Admin, or an admin granted you QuickBooks access on the **Members** page.

When one condition fails, the **QuickBooks** option in the **Export** menu stays missing or disabled.

## Create the draft invoice

To export the work order, complete the following steps:

1. Open the completed work order.
2. In the work order header, open the **Export** menu, and select **QuickBooks**, then **Create New Invoice**. On a phone, open the quick actions sheet, and find the same actions under **QuickBooks**.

   ![The Export menu with the QuickBooks submenu](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-12-export-menu-quickbooks.png)

   ![The quick actions sheet with the QuickBooks section, on a phone](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/mobile/qb-04-action-sheet-quickbooks.png)

3. Review the invoice details, and enter the dates:

   | Field | What to enter |
   | --- | --- |
   | **Service date** | The date of the work, for each line. |
   | **Invoice date** | The billing date. |
   | **Payment terms** | The terms for this customer, such as Net 30. |
   | **Due date** | The payment deadline. To fill this date from the invoice date and terms, select **Calculate from invoice date and terms**. |

4. To keep your entries without exporting, select **Save details**.
5. Confirm the export.

EquipQR leaves each unknown date empty. A work order that you create or complete today does not mean that the service took place today. For example, work performed on August 5 and billed on September 21 under Net 30 has a service date of August 5, an invoice date of September 21, and a due date of October 21.

The **Work order due date** stays a separate scheduling deadline. The export does not change that date.

After the export finishes, the work order header shows an invoice badge with the draft total and the invoice number.

![The work order header with the Invoice Draft badge](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-13-invoice-draft-badge.png)

## Review the draft in QuickBooks

To review and price the draft, complete the following steps:

1. In the **Export** menu, select **QuickBooks**, then **Open Invoice**. QuickBooks Online opens the draft.

   ![The Export menu after the invoice exists](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-14-export-menu-post-invoice.png)

2. Enter your standard rate on the preventative maintenance (PM) line. EquipQR sets the PM unit price to $0. Billable labor and parts keep their amounts.
3. Set the payment options that you want. EquipQR creates each invoice with online payments turned off.
4. Send the invoice from QuickBooks.

![A draft invoice in QuickBooks with labor and parts lines](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-15-qbo-invoice-top.png)

![The draft invoice totals, customer note, and hidden statement memo](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-16-qbo-invoice-totals.png)

To show service dates next to the service lines, open QuickBooks and select **Manage**, then **Customization**, then **Service date**. The printed column carries the label **Date**. Check your customer view and your printable invoice, because a phone can hide the dates behind the invoice details.

For the field-by-field mapping, see the [QuickBooks invoice mapping](../../reference/quickbooks-invoice-mapping).

## Update the invoice after a change

To send a changed work order to the existing invoice, complete the following steps:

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
- [Complete a PM job and invoice the job in QuickBooks](../../tutorials/invoice-pm-job-in-quickbooks): follow one job from creation to draft invoice.
- [QuickBooks invoice mapping](../../reference/quickbooks-invoice-mapping): where each work order field appears on the invoice.
