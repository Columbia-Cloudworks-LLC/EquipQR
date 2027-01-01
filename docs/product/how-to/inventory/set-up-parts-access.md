---
title: "Delegate inventory with Parts Access"
description: "Grant Parts Manager and Parts Consumer access without giving anyone an admin role."
lastReviewed: 2026-07-06
personas: ["admin","owner"]
requirement: "Must be Organization Owner or Admin."
---

# Delegate inventory with Parts Access

**For:** Admin, Owner  
**Last reviewed:** 2026-07-06

::: info Requires
Must be Organization Owner or Admin.
:::

By default, only Owners and Admins can see or edit inventory. The **Parts Access** panel grants inventory access to other members without admin privileges.

<GuidePlayer guide="how-set-up-parts-access" />

## Before you begin

Decide which level of access each member needs:

| Grant | What the member can do |
| --- | --- |
| **Parts Manager** | Create, edit, delete, and adjust inventory items. |
| **Parts Consumer** | View inventory and use Part Lookup. Cannot edit items. |
| No grant | Cannot open inventory. |

## Grant access

To grant inventory access, complete the following steps:

1. In **Inventory**, select **Parts Access**, next to **Add Item**. On a phone, select the **Update parts access** link at the bottom of the inventory list.
2. In the section for the grant, select **Add**. A searchable member picker opens.
3. Select one or more members. The picker also offers select all, select none, and inverse controls.
4. Confirm.

EquipQR applies the access right away.

## Remove access

To remove a member's inventory access, complete the following steps:

1. In the **Parts Access** panel, find the member's row.
2. Select the trash icon, and confirm.

The member keeps any other grant that the member still holds.

::: tip Also on the Members page
The **Parts Manager** and **Parts Consumer** toggles also appear for each member under **Organization**, then **Members**. There, you review inventory access next to the member's other permissions.
:::

## Related pages

The following page covers the first task for a new Parts Manager:

- [Add an inventory item](./add-inventory-item): create a part with stock levels.
