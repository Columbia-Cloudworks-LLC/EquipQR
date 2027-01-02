---
title: "Import a CSV file"
description: "Import customers, parts or machines and check the records that EquipQR saved."
personas: ["owner","admin"]
---

# Import a CSV file

**For** Shop owners and admins

Check your shop, then open **Data & privacy** in the shop settings. Under **Shop data**, find **Import CSV**. Choose one record type for each comma-separated values (CSV) file.

<GuidePlayer guide="how-import-csv" />

## Import customers or parts

**1.** Choose **Customers** or **Parts**. Select **Download CSV template** and keep the column headings.

**2.** Enter a name for each row. For parts, use whole numbers for stock counts. Save a UTF-8 CSV file under 2 MB with 1 to 500 data rows.

**3.** Choose the file. Review the sample rows, ignored columns and errors. Fix mistakes in the file and choose the file again.

**4.** Select **Import customers** or **Import parts**. Compare the imported and skipped counts with your original file.

EquipQR skips customers with matching names or email addresses. For parts, EquipQR checks the stock keeping unit (SKU) or external ID. When both fields are empty, EquipQR checks the part name.

## Import equipment

**1.** Choose **Equipment** and select **Import equipment**. Upload a CSV file with up to 10,000 data rows and a maximum size of 5 MB.

**2.** Match columns for manufacturer, model and serial number. Choose a team for new machines if needed. Select **Preview Import**.

**3.** Review matches and errors. Select **Download Error Report** if needed. EquipQR skips rows with errors.

**4.** Select **Start Import**. Check the processed and failed counts, then [find a machine](../equipment/find-equipment) to confirm the details.
