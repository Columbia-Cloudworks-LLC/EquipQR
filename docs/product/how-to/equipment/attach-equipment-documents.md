---
title: "Attach a PDF to equipment"
description: "Save a manual once, choose the machines it covers and review updates from Google Drive."
lastReviewed: 2026-12-30
personas: ["admin", "owner"]
---

# Attach a PDF to equipment

**For:** Admin, Owner

**Last reviewed:** 2026-12-30

Shop admins and the assigned service crew can read manuals from the equipment record or its QR scan. Keep titles, insurance and financing records in [Private documents](../administration/track-private-documents).

<GuidePlayer guide="how-attach-equipment-documents" />

## Attach a manual from a machine

Open the machine in **Equipment**. On **Details**, select **Manuals and documents** and then **Attach or manage manuals**.

For a manual already in the shop, open **Library** and select **Attach here**. Otherwise, select **Add manuals**.

Choose **Save shop copies** and upload PDFs from your device or select **Google Drive** if available. Select up to 25 PDFs at a time, each up to 25 MB.

Check the title and document type. To add more machines, review the equipment selection. Filter by make, model or team and check serial numbers. Clear any machines the manual excludes.

Select **Attach** for one file or check the files and select **Save selection** for a batch.

A shop copy uses storage once. The crew can read it without Google access. For a live link instead, select **Keep in Google Drive**. Choose a file or paste its link and enter a title. Each reader needs permission in Google Drive. Changes to a linked file appear immediately.

## Review a folder of manuals

[Connect Google Workspace](../integrations/connect-google-workspace) and grant Drive access. Use the confirmed admin account that connected Workspace.

In **Equipment**, open **Manual library** and select **Drive folder**. Choose a dedicated manuals folder or paste its link.

Choose whether the scan includes subfolders and whether EquipQR checks for updates automatically. Confirm access and select **Connect and scan**.

Review the downloadable PDFs. Check filename and folder matches. If a file has no match, select **Suggest from PDF text**. EquipQR reads up to five pages on this device.

Check the machines for each file. Select the files you want and save your selection. A file without an assignment stays in the library.

For changed copies, review the new PDF before publishing it across the fleet. To download an earlier copy, open **Manage** and **Versions and source**.

When another admin publishes a PDF, the open **Drive folder** updates its review count within a few seconds. Keep the tab visible and online. This check uses the last scan and leaves an active review alone.

A scan never publishes files. Disconnecting the folder leaves shop copies intact.

## Review matching equipment

Open **Manual library** and select **Manage** on a manual. Open **Compatibility rules** and choose one or more makes and models.

Keep admin review for new matches or select **Automatically assign to current and future matches without review**. Check the selected count and save.

For admin review, use **Needs assignment review** in the library. Open **Manage**, select suggested matches, check the list and save.

To skip a machine, detach its manual. This exclusion takes priority over automatic matches. Other machines keep their copies. To reverse an exclusion, attach the manual again.

To remove a link from an archived record, open **Manage** and uncheck the record under **Released equipment**. Save the change. You cannot reattach a manual to a released record.

## Save a PDF for field work

While online, open **Manuals and documents** on the machine and select **Save offline for 7 days**. Keep the equipment record available on the same device.

When an admin publishes a revision, an open dialog checks for it every five seconds. While the app is online, it also checks saved manuals for the active shop every five minutes and when you reconnect. When multiple machines use the same revision, tabs in the same browser profile can reuse its download for your account and shop. EquipQR checks access to each machine. Each saved copy keeps its original seven-day expiry.

Before going offline, check that the latest version says **Saved offline**. If you see **Retrying update**, the device still has the previous version. Leave the app connected until the download finishes. Signing out removes saved manuals. Drive links require a connection.

## Related pages

Learn how to [find equipment by serial number](./find-equipment) or [scan an equipment QR code](../field-work/scan-equipment-qr).
