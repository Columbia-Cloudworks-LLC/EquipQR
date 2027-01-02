---
title: "Change organization settings"
description: "Edit the shop name and logo, set the sidebar color, choose the default stock address and manage shop files."
personas: ["admin","owner"]
---

# Change organization settings

**For** Shop owners and admins

Open **Settings**. Under **Organization**, choose **Overview**. Check the shop name and your role. These settings apply to the selected shop.

<GuidePlayer guide="how-change-organization-settings-complete" />

## Change the name or logo

Select **Edit profile**. Edit **Organization Name** and choose **Save Changes**. Check for **Organization settings updated**. Changes to **Organization Logo** take effect immediately.

## Choose a sidebar color

In **Overview**, under **Shop defaults**, choose **Sidebar color**. Pick the default color and select **Save Changes**. Members can choose their own color under **My account** in **Profile & display**.

## Set the default stock location

**1.** In **Overview** under **Shop defaults**, choose **Inventory location**.

**2.** Give the site a **Default Location Name**, such as Main parts room. Search for the address and select the correct result.

**3.** Select **Save default location**. Look for **Inventory default location saved** and check the site on **Overview**.

Parts with a storage address of their own keep it. See [Manage inventory storage locations](../inventory/manage-storage-locations).

## Import a CSV file

Open **Data & privacy**. Under **Shop data**, select **Customers**, **Parts** or **Equipment**. For equipment, select **Import equipment** to open the import wizard.

For customers or parts, select **Download CSV template**. Include a name for each row. Use up to 500 rows and 2 MB per file. Choose the file, review the sample and check for ignored columns and errors. Fix any errors before selecting the file again.

Select **Import customers** or **Import parts**. Check the counts for new records and skipped duplicates. Customers match by name or email. Parts match by SKU or external ID. If both are blank, parts match by name. Imports skip matches and leave existing records unchanged. Positive starting quantities create inventory transactions.

## Download shop records

Only the owner can export the whole shop. Under **Shop data**, choose **JSON** or **CSV** and select **Export shop data**. Check for **Shop export ready**. CSV creates a ZIP archive. JSON keeps records and counts together.

The files include contacts, equipment, work orders, inventory, charges, estimates, checklists and forms. They exclude private notes, uploaded files, scan logs and credentials. Keep the download in a secure location. The export reads each section in turn, so changes during the download can affect the results.

## Related pages

[Connect QuickBooks Online](../integrations/connect-quickbooks)

[Connect Google Workspace](../integrations/connect-google-workspace)

[Transfer shop ownership](./transfer-ownership)
