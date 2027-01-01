---
title: "Connect Google Workspace"
description: "Bring your Google Workspace directory into EquipQR so that you can import members and export to Google Drive."
lastReviewed: 2026-12-16
personas: ["admin","owner"]
requirement: "Must be a Google Workspace super-admin for your domain and an EquipQR Organization Owner or Admin."
---

# Connect Google Workspace

**For:** Admin, Owner  
**Last reviewed:** 2026-12-16

::: info Requires
Must be a Google Workspace super-admin for your domain and an EquipQR Organization Owner or Admin.
:::

The Google Workspace integration reads your directory so that you can import members into EquipQR. The integration is optional. Without the integration, you invite members by hand, and the rest of EquipQR works the same way.

<GuidePlayer guide="how-connect-google-workspace" />

## Connect your directory

To connect Google Workspace, complete the following steps:

1. From the sidebar or the mobile **Menu**, select **Integrations** under **Manage**. Look for **Google Workspace**.
2. Select **Connect** on the **Google Workspace** card.
3. Sign in with a Google Workspace administrator account.
4. Approve the directory access on the Google consent screen.

EquipQR first requests your identity and the `admin.directory.user.readonly` scope. With that access, member import and directory sync can start right after onboarding.

<GuidePlayer guide="connect-desktop" mobile="connect-mobile" />

## Import members

To import people from your directory, complete the following steps:

1. On **Integrations** or on Workspace onboarding, select **Sync Directory**.
2. Select the people that you want to import into EquipQR.

## Grant export access

EquipQR requests Google Drive, Docs, and Sheets access later, at the moment that you need an export. Google adds the new access to the access that you already granted.

When the Google Workspace card shows **Permissions needed**, directory sync works, and the export access is missing. To grant the export access, select **Finish authorization**. Google does not repeat the directory consent.

## Disconnect Google Workspace

To disconnect, select **Disconnect** on **Integrations** or on Workspace onboarding. A disconnect has the following effects:

- EquipQR loses its Google access.
- EquipQR clears the cached copy of your directory.
- EquipQR releases the claim on your Workspace domain, so onboarding can start again from the beginning.

Your organization members and your EquipQR data remain. To connect again, return to Workspace onboarding.
