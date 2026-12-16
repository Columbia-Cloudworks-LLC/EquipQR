---
title: "Change organization settings"
description: "Set the organization name, time zone, branding, and inventory default location as an Owner or Admin."
lastReviewed: 2026-12-16
personas: ["admin","owner"]
---

# Change organization settings

**For:** Admin, Owner  
**Last reviewed:** 2026-12-16

Organization settings apply to every member of your organization. The **Organization** page holds the settings in tabs, including **Settings**, **Members**, **Teams**, and **Integrations**.

## Change the general settings

To change the name, time zone, or branding, complete the following steps:

1. In the sidebar, under **Infrastructure**, select **Organization**.
2. Select the **Settings** tab.
3. Change the name, the time zone, the branding color, or the display preferences.
4. Save your changes.

The branding color recolors the sidebar for every member of the organization.

## Import a CSV file

Open **Organization** > **Settings** > **Shop data**. Owners and admins can import records.

Choose **Customers**, **Parts** or **Equipment**. Equipment opens the existing import wizard.

For customers or parts, download the CSV template. Include a name for each row. Use up to 500 rows and 2 MB per file.

Choose your file. Review the sample, ignored columns and errors. If you see errors, fix the file and select it again.

Select **Import customers** or **Import parts**. Check the number of new records and skipped duplicates.

Customers match by name or email. Parts match by SKU or external ID. If both are blank, parts match by name. Imports skip matches and leave existing records unchanged. Positive starting quantities create an inventory transaction.

## Download shop records

Only the owner can export the whole shop. In **Shop data**, choose **JSON** or **CSV**, then select **Export all shop data**. The CSV download is a ZIP file with a manifest and a file for each section. JSON keeps the records and counts together in one file.

The files include contacts, equipment, work orders, inventory, charges, estimates, checklists and forms. They exclude private notes, uploaded files, scan logs and credentials. Keep your download in a secure location. The export reads each section in turn, so changes during the download may appear in some sections.

## Set the inventory default location

The inventory default location is the storage address that every inventory part inherits. A part stops inheriting the default once you save a part-specific override.

To set the default, complete the following steps:

1. On the **Settings** tab, scroll to **Inventory Default Location**.
2. Set the address in one of the following ways:

   - Search for the place by name.
   - Adjust the map pin.
   - Capture your live GPS position.

3. Save the setting.

![The organization inventory default location setting](https://supabase.equipqr.app/storage/v1/object/public/docs-media/support/location-maps/desktop/07-organization-inventory-default.png)

## Find the integrations

To connect QuickBooks Online or Google Workspace, select the **Integrations** tab. Each integration has its own connect button and status indicator.

## Related pages

The following pages cover the settings that this page points to:

- [Manage inventory storage locations](../inventory/manage-storage-locations): how a part inherits or overrides the default address.
- [Connect QuickBooks](../integrations/connect-quickbooks): authorize invoice export.
- [Connect Google Workspace](../integrations/connect-google-workspace): bring your directory into EquipQR.
