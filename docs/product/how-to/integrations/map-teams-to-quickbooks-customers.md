---
title: "Map teams to QuickBooks customers"
description: "Link each customer team to a QuickBooks customer so that invoice export posts to the right account."
lastReviewed: 2026-12-16
personas: ["admin","owner"]
requirement: "Connect QuickBooks first. Only Organization Owners and Admins can link customer accounts."
---

# Map teams to QuickBooks customers

**For:** Admin, Owner  
**Last reviewed:** 2026-12-16

::: info Requires
Connect QuickBooks first. Only Organization Owners and Admins can link customer accounts.
:::

EquipQR represents an external customer that you service as a team of the **Customer** type. When you link that team's customer account to a QuickBooks customer, invoice export posts to that customer.

::: tip Map before you export
Map every active customer team before you start exporting. EquipQR blocks an export from a team without a mapping.
:::

Start with a connected QuickBooks company and the name of the customer you bill.

<GuidePlayer guide="how-map-teams-to-quickbooks-customers-complete" />

## Link a team to a QuickBooks customer

To link a customer team, complete the following steps:

1. From the sidebar or the mobile **Menu**, select **Teams**. A linked team shows a green **QuickBooks synced** badge in the list.
2. Open the team for your customer.
3. Find the **Customer account** card on the team page. The card holds the billing and service identity for the team. QuickBooks sync lives on this card and not in **Edit Team**.
4. Under **QuickBooks invoice export**, check for **Linked for invoice export**. If the correct customer is already linked, keep the current link.
5. For a customer already mapped in EquipQR, select **Link existing account** and choose the account. For a new customer, choose **Import from QuickBooks**, search by name and select **Import & link**.
6. To correct an existing link, select **Change QB customer**. Review the teams that share this account before choosing **Update link**.

Reopen the team. Check the billing name and QuickBooks ID. The card shows a green **Linked for invoice export** badge with the QuickBooks customer ID and the last sync date.

## Refresh or remove a link

The **QuickBooks invoice export** section also offers the following actions:

| Action | Result |
| --- | --- |
| **Sync from QuickBooks** | Refreshes the cached name, contact details, and tax status from QuickBooks. |
| **Unlink** | Removes the mapping. EquipQR blocks exports from this team until you link a customer again. |

## What syncs from QuickBooks

EquipQR copies the following data from the linked QuickBooks customer:

- **Contacts.** The mobile number, primary email, and primary phone appear as read-only entries in the **Customer contacts** section, below the account card. Team managers can still add manual external contacts.
- **Tax status.** EquipQR applies the customer's tax-exempt status to exported invoices.

## Related pages

The following pages cover the steps before and after mapping:

- [Connect QuickBooks](./connect-quickbooks): authorize the integration.
- [Export a work order to QuickBooks](./export-work-order-to-quickbooks): create an unsent invoice.
