---
title: "Bulk edit inventory"
description: "Update many existing inventory records in one grid."
lastReviewed: 2026-12-16
personas: ["admin","owner"]
requirement: "Must be Owner, Admin, or an assigned Parts Manager."
---

# Bulk edit inventory

**For:** Admin, Owner  
**Last reviewed:** 2026-12-16

::: info Requires
Must be Owner, Admin, or an assigned Parts Manager.
:::

The bulk inventory grid changes many existing parts in one pass.

<GuidePlayer guide="how-bulk-edit-inventory" />

## Edit items in the grid

To change several inventory records at once, complete the following steps:

1. On desktop, open **Inventory**, then **Add Item** and **Bulk edit existing items**. On a phone, use **Add item** for a single part. You can also open `/dashboard/inventory/bulk` directly.
2. Check the number of items in scope. Opening the grid from a filtered list keeps the matching items. Opening the grid directly includes all locations. Select a row with a single click.
3. Double-click a cell, and change the value. You can edit the name, SKU, location, quantity, threshold, and default unit cost.
4. To give several items the same value, select the rows first, then apply the edit to the selection.
5. Review the highlighted cells. Each highlight marks a change that you have not saved.
6. Select **Commit**. Check the old and new values for each bin and select **Confirm changes**. A quantity sets the shelf total. To add a delivery to stock, [receive the shipment](./receive-a-shipment).

When a row fails validation or fails to save, the grid reports the failure. You then correct only the rows that failed.

## Related pages

The following pages cover related inventory tasks:

- [Add an inventory item](./add-inventory-item): create a new part.
- [Create an alternate part group](./set-up-alternate-part-groups): define substitute parts.
