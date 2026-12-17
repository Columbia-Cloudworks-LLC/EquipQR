---
title: "Use the audit log"
description: "See who changed what and when, filter the record, and export audit evidence."
lastReviewed: 2026-12-16
personas: ["admin","owner"]
requirement: "Must be Organization Owner or Admin."
---

# Use the audit log

**For:** Admin, Owner  
**Last reviewed:** 2026-12-16

::: info Requires
Must be Organization Owner or Admin. The audit log holds sensitive information. No other role can read the log, in the app or in the database.
:::

The audit log records every change in one organization: who made the change, what changed, and when. EquipQR never edits or deletes an audit event, so the log serves as evidence for investigations and compliance.

## Find an event

To find and inspect an event, complete the following steps:

1. From the sidebar or the mobile **Menu**, select **Organization**, then the **Audit Log** tab. An old bookmark to the earlier sidebar location redirects here.
2. Filter the list by entity type, action, actor, or date range.
3. To zoom in on a window of activity, use the timeline histogram.
4. Select a row. The event shows the person, the change, and the related record.

::: tip Start from a record
The detail page for a work order or an inventory item links to the audit log with a filter for that record already applied.
:::

## Export audit evidence

To export the filtered view, open the download menu, and select **CSV** or **JSON**.

EquipQR treats audit exports as a separate path:

- Work order exports, report exports, and other data exports never include audit entries.
- Every audit export notifies the organization's admins.

## Related pages

The following page covers the other admin privacy tool:

- [Process privacy requests](./process-privacy-requests): handle data subject requests in the DSR Cockpit.
