---
title: "Location sources and maps"
description: "How EquipQR picks the effective location for equipment from scan GPS, the equipment address, and the team address."
lastReviewed: 2026-12-16
personas: ["admin","owner","manager","technician"]
---

# Location sources and maps

**For:** Admin, Owner, Manager, Technician  
**Last reviewed:** 2026-12-16

EquipQR can know several locations for one piece of equipment. Each location comes from a different source. The map shows one of them, called the **effective location**. You can preview every source without changing the equipment record.

## How EquipQR picks the effective location

EquipQR checks the sources in the following order and uses the first one that has coordinates:

1. **Last known scan GPS.** A recent QR scan captured coordinates, and your organization turned on scan location collection.
2. **Equipment assigned address.** Someone saved a street address or a map pin on the equipment record.
3. **Legacy location text.** An older free-text location value carries coordinates.
4. **Team location.** The team has a saved location with coordinates and none of the earlier sources has coordinates.

## Where you see location sources

The same source labels appear in three places:

| Place | What the location control does |
| --- | --- |
| Fleet map | The **Location Source** control colors and filters the markers by source. |
| Equipment detail page | The header of the location card switches the small map and the address row between sources. |
| Work order detail page | A work order with linked equipment shows the same source menu and small map. On a phone, the map sits under **Equipment Details**. |

The source menu offers **Effective location**, **Team location**, **Equipment location**, and **Last known scan**. A different selection changes only the preview. The equipment record stays the same until you save an address.

On a phone, expand **Location & map** first. If the map shows **Map unavailable**, check the address below it and choose **Retry** when you have a connection. The walkthrough shows the source controls with the map offline.

<GuidePlayer guide="location-desktop" mobile="location-mobile" />

## How a saved address changes the result

A saved equipment address always beats the team address. The following actions save an equipment address:

- **A typed or searched address.** The pencil icon on the address row opens a street address search.
- **A live-location capture.** The navigation icon opens a map with a center pin. You move the map under the pin and confirm.

A capture that stores coordinates without a street address still counts as the equipment's assigned location. The saved coordinates take priority over the team address.

## How the team fallback works

A team fallback suits equipment that stays at the team's site. While the fallback applies, the team headquarters address stands in for the equipment. The **Team location** source previews the team pin and leaves any saved equipment address in place.

## Location on a phone

Expand **Location & map** below the machine summary. Use **Location source** to preview another source. If you have edit access, use the pencil to set an address or the location arrow to capture your position.

## Related pages

The following pages cover the tasks that set or use a location:

- [Use the fleet map](../how-to/equipment/use-fleet-map): filter the map by location source.
- [Add a piece of equipment](../how-to/equipment/add-equipment): set a location on a new record.
- [Manage inventory storage locations](../how-to/inventory/manage-storage-locations): set the address for inventory parts.
- [Teams and roles FAQ](./teams-and-roles-faq): when a team location replaces an equipment pin.
- [Work order lifecycle](./work-order-lifecycle): where the map appears on a work order.
