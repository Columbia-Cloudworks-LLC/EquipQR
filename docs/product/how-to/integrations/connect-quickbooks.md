---
title: "Connect QuickBooks"
description: "Authorize EquipQR to create draft invoices in your QuickBooks Online company."
lastReviewed: 2026-07-07
personas: ["admin","owner"]
requirement: "Must be Organization Owner or Admin."
---

# Connect QuickBooks

**For:** Admin, Owner  
**Last reviewed:** 2026-07-07

::: info Requires
Must be Organization Owner or Admin.
:::

The QuickBooks integration sends completed work orders to QuickBooks Online as **draft invoices**. You still review and send every invoice from QuickBooks, so you keep full control of customer billing.

## Connect your company

To connect EquipQR to QuickBooks Online, complete the following steps:

1. In the sidebar, select **Integrations**. You can also select **Organization**, then the **Integrations** tab. The **QuickBooks Online** card sits at the top of the list.
2. Select **Connect to QuickBooks Online**. EquipQR sends you to QuickBooks.
3. Sign in to the QuickBooks company that you want to connect.
4. Approve the requested access. EquipQR reads customers, items, invoices, and payments. EquipQR writes draft invoices and can create a missing product or service item for a draft. EquipQR does not touch payroll or banking.

QuickBooks returns you to the **Integrations** tab, where the **QuickBooks Online** card shows a **Connected** badge. The card also offers **Disconnect** and a shortcut that manages the connection inside QuickBooks.

![The Integrations page with QuickBooks Online connected](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-01-integrations-connected.png)

![The Integrations page with QuickBooks connected, on a phone](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/mobile/qb-01-integrations-connected.png)

## Keep the connection healthy

EquipQR refreshes the QuickBooks connection in the background, so a manual reconnect is rare. A QuickBooks access token expires after 100 days.

When the connection health indicator in the top bar turns red, return to the **Integrations** tab and connect again.

## Next step

Before you export an invoice, [map your teams to QuickBooks customers](./map-teams-to-quickbooks-customers).

## Related pages

The following pages cover the rest of the invoicing setup:

- [Map teams to QuickBooks customers](./map-teams-to-quickbooks-customers): choose where each team's invoices post.
- [Export a work order to QuickBooks](./export-work-order-to-quickbooks): create a draft invoice.
