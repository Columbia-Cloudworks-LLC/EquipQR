---
title: "Adjust inventory quantity"
description: "Add or take stock, record a reason, and review the transaction history."
lastReviewed: 2026-12-16
personas: ["manager","admin","owner"]
requirement: "Must be Owner, Admin, or an assigned Parts Manager."
---

# Adjust inventory quantity

**For:** Manager, Admin, Owner  
**Last reviewed:** 2026-12-16

::: info Requires
Must be Owner, Admin, or an assigned Parts Manager.
:::

A quantity adjustment changes the stock count for one part and records who made the change. EquipQR never deletes an adjustment.

<GuidePlayer guide="how-adjust-inventory-quantity-complete" />

## Adjust the quantity

To add or take stock, complete the following steps:

1. In **Inventory**, select an item. The header of the detail page shows the current stock.
2. Select **Adjust Quantity** on desktop or **Adjust Qty** on a phone.
3. If the screen shows **Pick stock** or **Receive a find**, check bins, lots and holds in [Receiving](./receive-a-shipment). For simple counts, enter a **Reason** first. The one-unit controls save immediately.
4. Choose an adjustment:

   - To change the count by one unit, select **Add 1** or **Take 1**.
   - To change the count by a custom quantity, select **Add More** or **Take More**, and enter the quantity.

5. Check the count and transaction history. For example, taking two should change a recorded count of ten to eight.

## Review the transaction history

To see every change to the stock count, select the **Transaction History** tab. Each entry shows the time, the person, the quantity change, and the reason. The tab also lists the parts that work orders consumed.

## Correct a mistake

To correct a wrong adjustment, enter an offsetting adjustment with a clear reason.

## Related pages

The following page covers the item record:

- [Add an inventory item](./add-inventory-item): create a part with stock levels.
