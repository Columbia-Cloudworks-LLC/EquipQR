---
title: "Add an inventory item"
description: "Create a part with stock levels and a QR code so that technicians can scan the part from a bin."
lastReviewed: 2026-12-16
personas: ["admin","owner","manager"]
requirement: "Must be Owner, Admin, or an assigned Parts Manager."
---

# Add an inventory item

**For:** Admin, Owner, Manager  
**Last reviewed:** 2026-12-16

::: info Requires
Must be Owner, Admin, or an assigned Parts Manager.
:::

An inventory item records one part: its identity, its stock level, and its cost. To change many existing parts at once, see [Bulk edit inventory](./bulk-edit-inventory).

<GuidePlayer guide="how-add-inventory-item" />

## Create the item

To add a part to inventory, complete the following steps:

1. From the sidebar or the mobile **Menu**, select **Inventory**. The list shows every part in your organization, and you can filter the list by team.
2. Choose **Add Item**, then **Add Single Item**. On a phone, tap **Add item**.
3. Enter the basic information:

   | Field | What to enter |
   | --- | --- |
   | **Name** | A descriptive name, for example "Oil Filter - CAT 320". |
   | **SKU** | Your internal part number, also called a stock keeping unit (SKU). |
   | **External ID** | The manufacturer barcode or Universal Product Code (UPC) that people scan. |
   | **Description** | Optional details that help field staff identify the part. |

4. Enter the stock levels:

   | Field | What to enter |
   | --- | --- |
   | **Quantity on Hand** | The current stock count. |
   | **Low Stock Threshold** | The count at which EquipQR alerts Parts Managers. The alert fires when stock reaches or drops below this number. |
   | **Default Unit Cost** | The cost that EquipQR copies into work order costs. |
   | **Location Name** | An optional nickname, such as "Shelf A-3". The nickname does not place a map pin. |

5. Save the item.

## Print the bin label

To print a QR label for the bin, complete the following steps:

1. Open the item's detail page.
2. Tap the QR icon.
3. Print the label, and attach the label to the bin.

Technicians scan the label on the way to a job.

## Related pages

The following pages cover the next inventory tasks:

- [Adjust inventory quantity](./adjust-inventory-quantity): add or take stock.
- [Manage inventory storage locations](./manage-storage-locations): set the address that maps and directions use.
- [Delegate inventory with Parts Access](./set-up-parts-access): let more people manage or view inventory.
