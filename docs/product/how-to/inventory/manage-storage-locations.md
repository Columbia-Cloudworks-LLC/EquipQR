---
title: "Manage inventory storage locations"
description: "Set the organization default storage address, override the address for one part, and get directions from the map."
lastReviewed: 2026-07-04
personas: ["admin","owner","manager"]
requirement: "Must be Owner, Admin, or an assigned Parts Manager to edit storage addresses."
---

# Manage inventory storage locations

**For:** Admin, Owner, Manager  
**Last reviewed:** 2026-07-04

::: info Requires
Must be Owner, Admin, or an assigned Parts Manager to edit storage addresses.
:::

A storage address tells technicians where a part physically sits. Every part inherits the organization default address until you save a part-specific override.

## Before you begin

An inventory part carries two separate location fields. Make sure that you edit the right one:

| Field | Purpose |
| --- | --- |
| **Location Name** | A nickname such as "Shelf A-3" or "Truck 4". The nickname does not place a map pin. |
| **Storage address** | A structured street address or map coordinates. Maps, inheritance, and Google Maps directions use this address. |

A scan of an inventory QR code never changes either field. A scan only adjusts quantity or opens a lookup.

## Set the organization default

To set the address that every part inherits, complete the following steps:

1. In the sidebar, select **Organization**, then **Settings**.
2. Find **Inventory Default Location**.
3. Set the address in one of the following ways:

   - Search for the place by name.
   - Move the map under the center pin.
   - Select **Use my current location**.

4. Save the setting.

![The organization inventory default location setting](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/07-organization-inventory-default.png)

Only Owners and Admins can change the organization default.

## Override the address for one part

To give one part its own address, complete the following steps:

1. Open the inventory item's detail page.
2. Find the **Storage address** block. The block states whether the part inherits the organization default or uses its own address.
3. Select **Override address**. When the part already has an override, select **Edit part address**.
4. Set the address, and save.

![The effective storage location on an inventory item](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/06-inventory-item-effective-location.png)

## Get directions to a part

When a part has coordinates, the detail page shows a small read-only map. To open Google Maps directions to the stockroom or yard, tap the map or the address.

![The inventory map and directions on a phone](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/mobile/04-inventory-item-map-directions.png)

## Related pages

The following pages cover related settings and background:

- [Add an inventory item](./add-inventory-item): create a part and set its location name.
- [Change organization settings](../administration/change-organization-settings): the other organization-wide settings.
- [Location sources and maps](../../concepts/location-sources-and-maps): how EquipQR locates equipment.
