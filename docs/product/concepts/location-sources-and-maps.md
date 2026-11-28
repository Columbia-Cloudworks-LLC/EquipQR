---
title: "Location sources and maps"
description: "How EquipQR picks the effective location for equipment from scan GPS, the equipment address, and the team address."
lastReviewed: 2026-07-04
personas: ["admin","owner","manager","technician"]
---

# Location sources and maps

**For:** Admin, Owner, Manager, Technician  
**Last reviewed:** 2026-07-04

EquipQR can know several locations for one piece of equipment. Each location comes from a different source. The map shows one of them, called the **effective location**. You can preview every source without changing the equipment record.

## How EquipQR picks the effective location

EquipQR checks the sources in the following order and uses the first one that has coordinates:

1. **Last known scan GPS.** A recent QR scan captured coordinates, and your organization turned on scan location collection.
2. **Equipment assigned address.** Someone saved a street address or a map pin on the equipment record.
3. **Legacy location text.** An older free-text location value carries coordinates.
4. **Team location.** The team turned on **Override equipment location**, and the equipment still accepts the team address as a fallback.

## Where you see location sources

The same source labels appear in three places:

| Place | What the location control does |
| --- | --- |
| Fleet map | The **Location Source** control colors and filters the markers by source. |
| Equipment detail page | The header of the location card switches the small map and the address row between sources. |
| Work order detail page | A work order with linked equipment shows the same source menu and small map. On a phone, the map sits under **Equipment Details**. |

![The location source filter on the fleet map](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/01-fleet-map-source-filter.png)

![The location source menu on the equipment detail page](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/02-equipment-detail-location-source.png)

![The location map on a work order](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/09-work-order-location-map.png)

The source menu offers **Effective location**, **Team location**, **Equipment location**, and **Last known scan**. A different selection changes only the preview. The equipment record stays the same until you save an address.

## How a saved address changes the result

A saved equipment address always beats the team address. The following actions save an equipment address:

- **A typed or searched address.** The pencil icon on the address row opens a street address search.
- **A live-location capture.** The navigation icon opens a map with a center pin. You move the map under the pin and confirm.

A capture that stores coordinates without a street address still counts as the equipment's assigned location. Either action turns off the team fallback for that piece of equipment.

![The address actions on the equipment address row](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/03-equipment-inline-address-actions.png)

![The live location capture dialog](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/04-live-location-modal.png)

## How the team fallback works

A team fallback suits equipment that stays at the team's site. While the fallback applies, the team headquarters address stands in for the equipment. The **Team location** source previews the team pin and leaves any saved equipment address in place.

![A preview of the team location fallback](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/05-equipment-team-location-fallback.png)

## Location on a phone

The equipment detail page on a phone carries the same location card, below the header. A technician in the field can switch sources, edit the address, and capture a live GPS position.

![The location source menu on a phone](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/mobile/01-equipment-detail-location-source.png)

![The address actions on a phone](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/mobile/02-equipment-inline-address-actions.png)

## Related pages

The following pages cover the tasks that set or use a location:

- [Use the fleet map](../how-to/equipment/use-fleet-map): filter the map by location source.
- [Add a piece of equipment](../how-to/equipment/add-equipment): set a location on a new record.
- [Manage inventory storage locations](../how-to/inventory/manage-storage-locations): set the address for inventory parts.
- [Teams and roles FAQ](./teams-and-roles-faq): when a team location replaces an equipment pin.
- [Work order lifecycle](./work-order-lifecycle): where the map appears on a work order.
- [Desktop walkthrough video](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/demo.mp4) and [mobile walkthrough video](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/mobile/demo.mp4): watch the location controls in use.
