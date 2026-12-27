---
title: "Set up Quick Forms"
description: "Build a public data-collection form, share the form with a QR code, and export the submissions."
personas: ["owner","admin"]
requirement: "Organization Owner or Admin."
---

# Set up Quick Forms

**For:** Organization Owner, Admin

::: info Requires
Organization Owner or Admin. Members cannot see forms, QR links, or submissions, because a form can collect sensitive data.
:::

A Quick Form is a public form that anyone can open from a QR code, without an EquipQR account. A Quick Form stands alone: the form does not belong to equipment or to a team. Typical uses include time sheets, secure-area checks, and assembly-line checklists.

## Create a form

To create a Quick Form, complete the following steps:

1. From the sidebar or the mobile **Menu**, under **Shop Tools**, select **Quick Forms**.
2. Select **New Quick Form**.
3. Enter a **Form name**, such as "Job Site Time Sheet".
4. Enter an optional **Description**. The form shows the description to each submitter at the top.
5. Select **Add field** for each question, and enter the **Field label**. A field holds short text, long text, a number, a date, or a checkbox. The optional help text appears under the field on the public form.
6. To ask each submitter for a GPS location, turn on the GPS location option. The submitter must consent, and a submitter can decline.
7. Choose **Create form**.

<GuidePlayer guide="forms-desktop" mobile="forms-mobile" />

## Share the form

To share the form, complete the following steps:

1. On the form, open the QR link.
2. Select **Generate link** when the form has no link yet.
3. Download the QR code as a PNG or JPG file, and print or post the code.

Anyone who scans the code opens the form at `/qr/quick-form/{token}` and submits without a sign-in.

## Replace an exposed link

To stop an old QR code from working, open the QR link, and select **Rotate link**. EquipQR creates a new public address and a new QR code.

::: warning Rotation breaks printed codes
After a rotation, every earlier printed QR code for the form stops working. Print the new code.
:::

## Review and export submissions

To review the submissions, complete the following steps:

1. On the **Quick Forms** page, open the **Ledger** tab.
2. Filter by form and by date range: **Last 7 days**, **Last 30 days**, or **All time**.
3. Select a submission to view its details.
4. To export every matching submission, choose **CSV**, **Excel**, or **PDF**.

EquipQR only adds rows to the ledger. No one can edit a submission.

## How EquipQR protects a public form

The following measures protect each form from abuse:

- A Cloudflare Turnstile check to prevent automated submissions.
- A 10-minute wait between entries on the same link, even from different phones.
- A limit of 5 submissions for each link in one hour.

## Related pages

The following page covers the equipment-based alternative:

- [Set up Daily Operator Check-Ins](./set-up-operator-daily-check-ins.md): collect a checklist for a specific machine.
