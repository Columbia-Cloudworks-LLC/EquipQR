---
title: "Use the audit log"
description: "See who changed what and when, filter the record, and export audit evidence."
lastReviewed: 2026-12-30
personas: ["admin","owner"]
requirement: "Must be Organization Owner or Admin."
---

# Use the audit log

**For:** Admin, Owner  
**Last reviewed:** 2026-12-30

::: info Requires
Must be Organization Owner or Admin. The audit log holds sensitive information. No other role can read the log, in the app or in the database.
:::

The audit log shows tracked events for one organization. Each event includes the time, the affected record, and the person who made the change when that information is available.

<GuidePlayer guide="how-use-audit-log" />

## Find an event

From the sidebar or the mobile **Menu**, select **Organization**, then the **Audit Log** tab.

Search by record or person name. You can also filter by record type, action, or date range. The default range covers the last 30 days.

To narrow the interval, select a timeline bar. The timeline groups events in UTC. The date picker uses your time zone.

To inspect an event, select a row. To see other events by the same person, select **Filter by this person** in the overview.

::: tip Start from a record
The detail page for a work order or an inventory item links to the full audit history for that record.
:::

## Export audit evidence

To export the filtered view, open the download menu and select **CSV** or **JSON**. Narrow the filters if more than 10,000 events match.

To export a selection, check two or more rows on the same page and choose Markdown, Excel, or PDF.

EquipQR notifies organization admins for each export that contains events. Work order and report exports do not include audit events.

## Related pages

The following page covers the other admin privacy tool:

- [Process privacy requests](./process-privacy-requests): handle data subject requests in the DSR Cockpit.
