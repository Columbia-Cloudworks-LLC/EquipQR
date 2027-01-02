---
title: "Connect QuickBooks"
description: "Authorize EquipQR to create unsent invoices in your QuickBooks Online company."
lastReviewed: 2026-12-16
personas: ["admin","owner"]
requirement: "Must be Organization Owner or Admin."
---

# Connect QuickBooks

**For:** Admin, Owner  
**Last reviewed:** 2026-12-16

::: info Requires
Must be Organization Owner or Admin.
:::

The QuickBooks integration creates unsent invoices in QuickBooks Online from completed work orders. They affect accounting when created. Review each invoice in QuickBooks before sending it to a customer.

<GuidePlayer guide="how-connect-quickbooks-complete" />

## Check the connection status

Open **Integrations** under **Manage** in the sidebar or mobile **Menu**. The example shows an unconfigured shop. If the connection button is missing, check your permissions and ask support whether QuickBooks is available for this environment.

## Connect your company

To connect EquipQR to QuickBooks Online, complete the following steps:

1. From the sidebar or the mobile **Menu**, select **Integrations**. You can also select **Organization**, then the **Integrations** tab. The **QuickBooks Online** card sits at the top of the list.
2. Select **Connect** on the **QuickBooks Online** card. EquipQR sends you to QuickBooks.
3. Sign in to the QuickBooks company that you want to connect.
4. Approve the requested access. EquipQR reads customers, items, invoices, and payments. EquipQR creates and updates invoices and can create a missing product or service item for an invoice. EquipQR does not touch payroll or banking.

5. Back in EquipQR, check the shop and the company under **Review company**. If the name is wrong, select **Choose another company**.
6. The person who started the connection must choose **Use this company** before the deadline. Switching companies can clear customer links. Check the impact before confirming a switch.

Reopen **Integrations**. Check the company name and the **Connected** badge on the **QuickBooks Online** card. The card also offers **Disconnect** and a shortcut that manages the connection inside QuickBooks.

## Keep the connection healthy

EquipQR refreshes the QuickBooks connection in the background, so a manual reconnect is rare.

When the connection health indicator in the top bar turns red, return to the **Integrations** tab and connect again.

## Next step

Before you export an invoice, [map your teams to QuickBooks customers](./map-teams-to-quickbooks-customers).

## Related pages

The following pages cover the rest of the invoicing setup:

- [Map teams to QuickBooks customers](./map-teams-to-quickbooks-customers): choose where each team's invoices post.
- [Export a work order to QuickBooks](./export-work-order-to-quickbooks): create an unsent invoice.
