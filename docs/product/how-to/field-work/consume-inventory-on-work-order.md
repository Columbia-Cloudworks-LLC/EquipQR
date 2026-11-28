---
title: "Consume inventory parts on a work order"
description: "Record the parts that you used on a repair so that EquipQR lowers stock and adds the cost to the work order."
lastReviewed: 2026-07-06
personas: ["technician","manager"]
requirement: "Must be Manager, Technician, or an assigned Parts Manager."
---

# Consume inventory parts on a work order

**For:** Technician, Manager  
**Last reviewed:** 2026-07-06

::: info Requires
Must be Manager, Technician, or an assigned Parts Manager.
:::

When you record a part on a work order, EquipQR deducts the quantity from stock on hand. EquipQR also adds the unit cost to the work order total, and the cost carries into the invoice.

## Record the part

To record a part that you used, complete the following steps:

1. Open the work order and scroll to the **Costs** section.
2. Tap **Add Item**.
3. Search for the part by name, stock keeping unit (SKU), or cross-reference number. The search also returns equivalent parts from alternate part groups.

   ![The dialog that adds a part from inventory](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/desktop/09-inventory-part-selector.png)

4. Enter the quantity that you used.
5. Save the item.

EquipQR adds the part to the work order cost lines. The inventory item's transaction history gains an entry that links to this work order.

![A consumed part on the work order cost lines](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/desktop/10-part-consumed-on-work-order.png)

![The field costs card on a phone](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/technician-field-work/mobile/05-mobile-field-costs-card.png)

::: tip Low stock
When the part drops below its low-stock threshold, EquipQR sends a low-stock alert to Parts Managers and Admins.
:::

## Related pages

The following pages cover related inventory tasks:

- [Add an inventory item](../inventory/add-inventory-item): create a part record.
- [Find a part with Part Lookup](../inventory/look-up-parts): search across your inventory.
