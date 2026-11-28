---
title: "Map teams to QuickBooks customers"
description: "Link each customer team to a QuickBooks customer so that invoice export posts to the right account."
lastReviewed: 2026-07-07
personas: ["admin","owner"]
requirement: "Connect QuickBooks first. Only Organization Owners and Admins can link customer accounts."
---

# Map teams to QuickBooks customers

**For:** Admin, Owner  
**Last reviewed:** 2026-07-07

::: info Requires
Connect QuickBooks first. Only Organization Owners and Admins can link customer accounts.
:::

EquipQR represents an external customer that you service as a team of the **Customer** type. When you link that team's customer account to a QuickBooks customer, invoice export posts to that customer.

::: tip Map before you export
Map every active customer team before you start exporting. EquipQR blocks an export from a team without a mapping.
:::

## Link a team to a QuickBooks customer

To link a customer team, complete the following steps:

1. In the sidebar, select **Teams**. A linked team shows a green **QuickBooks synced** badge in the list.

   ![The Teams list with a QuickBooks synced badge on one team](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-02-teams-list-sync-badge.png)

2. Open the team for your customer.
3. Find the **Customer account** card at the top of the team page. The card holds the billing and service identity for the team. QuickBooks sync lives on this card and not in **Edit Team**.
4. Under **QuickBooks invoice export**, select **Link different account** or **Change QB customer**. A searchable picker lists the live customers from QuickBooks.
5. Select the customer that this team bills to.

The card shows a green **Linked for invoice export** badge with the QuickBooks customer ID and the last sync date.

![The customer account card, linked for invoice export](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/desktop/qb-03-team-customer-account-linked.png)

![The customer account card with a QuickBooks link, on a phone](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/admin-integrations/mobile/qb-02-team-customer-card.png)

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
- [Export a work order to QuickBooks](./export-work-order-to-quickbooks): create a draft invoice.
