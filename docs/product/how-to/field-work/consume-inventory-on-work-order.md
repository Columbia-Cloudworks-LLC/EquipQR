---
title: "Consume inventory parts on a work order"
description: "Record the parts that you used on a repair so that EquipQR lowers stock and adds the cost to the work order."
lastReviewed: 2026-12-14
personas: ["technician","manager"]
requirement: "You need permission to edit work order costs and view inventory. Parts Consumers see compatible parts first."
---

# Consume inventory parts on a work order

**For:** Technician, Manager  
**Last reviewed:** 2026-12-14

::: info Requires
You need permission to edit work order costs and view inventory. Parts Consumers see compatible parts first.
:::

When you record a part on a work order, EquipQR deducts the quantity from stock on hand. The charge uses the [parts pricing tiers](../work-orders/estimate-a-repair) that your shop sets. If your shop has no tiers, the charge uses inventory cost. Check the displayed amount before adding the part.

## Record the part

To record a part that you used, complete the following steps:

1. Open the work order and scroll to the **Costs** section.
2. Tap **Add Cost Item** or **Add cost**. Parts Consumers see parts that fit the equipment on the work order. If the editor opens first, tap **Add from Inventory**.
3. Search for the part by name, stock keeping unit (SKU), or cross-reference number. The search also returns equivalent parts from alternate part groups.

   ![The dialog that adds a part from inventory](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/desktop/09-inventory-part-selector.png)

4. Select a part and enter the quantity that you used.
5. Tap **Add to Work Order**.

EquipQR adds the part to the work order cost lines. The inventory item's transaction history gains an entry that links to this work order.

To record something outside inventory, tap **Add custom item** in the parts list. Type the description in the new row, enter the quantity and unit price, and tap **Save**.

Without a connection, the picker shows saved inventory and cannot check which parts fit. Confirm the part number before you add it.

![A consumed part on the work order cost lines](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/desktop/10-part-consumed-on-work-order.png)

![The field costs card on a phone](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/mobile/05-mobile-field-costs-card.png)

::: tip Low stock
When the part drops below its low-stock threshold, EquipQR sends a low-stock alert to Parts Managers and Admins.
:::

## Related pages

The following pages cover related inventory tasks:

- [Add an inventory item](../inventory/add-inventory-item): create a part record.
- [Find a part with Part Lookup](../inventory/look-up-parts): search across your inventory.
