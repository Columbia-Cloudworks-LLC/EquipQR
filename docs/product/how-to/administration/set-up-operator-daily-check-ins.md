---
title: "Set up Daily Operator Check-Ins"
description: "Configure operator checklists, assign each checklist to equipment, print public QR links, and review the daily ledger."
lastReviewed: 2026-12-16
personas: ["owner", "admin"]
requirement: "Organization Owner or Admin."
---

# Set up Daily Operator Check-Ins

**For:** Organization Owner, Admin  
**Last reviewed:** 2026-12-16

::: info Requires
Organization Owner or Admin. Managers and Technicians do not see the **Daily Check-Ins** console.
:::

A Daily Operator Check-In lets an operator scan a public QR code and submit a checklist without an EquipQR account. For background on how check-ins work, see [Daily Operator Check-Ins](../../concepts/operator-daily-check-ins).

<GuidePlayer guide="how-set-up-operator-daily-check-ins-complete" />

## Choose or build a template

To create the checklist template, complete the following steps:

1. From the sidebar or the mobile **Menu**, under **Shop Tools**, select **Daily Check-Ins**.
2. Create the template in one of the following ways:

   - To start from a preset, expand **Starter catalog**, and clone a preset such as **Odometer Log** or **Daily Safety Walkaround**.
   - To start from an empty template, select **New template**.

3. Edit the **Data fields**. Data fields hold the values that the operator enters, such as name, odometer, and notes. Data fields can also hold client context, such as a timestamp and GPS position, and snapshots of the equipment record.
4. Edit the **Checklist items**. Checklist items hold the sections and the required pass or fail items.

A clone copies the starter template's fields and items into your organization. You cannot edit the starter catalog itself.

## Assign the checklist to equipment

To assign a template, use one of the following methods:

- **From the console:** on the template card, select **Assign to equipment**, and select one or more machines.
- **From an equipment record:** scroll to **Daily Operator Check-In**, pick a template, and add the assignment.

EquipQR creates a separate QR link for each assignment. For example, one template on ten trucks produces ten links, and each link belongs to one truck.

## Print the QR codes

To print the QR code for an assignment, complete the following steps:

1. Open the equipment record.
2. In **Daily Operator Check-In**, select **View QR code**. You can also select **QR Code** in the equipment header.
3. In the **QR code type** menu, select **Daily check-in: {template name}**.
4. Print or download the code.

You can assign a checklist on one device and print the code from another.

### Place the QR codes

The daily check-in QR code does not have to be physically affixed to the machine. Organizations commonly place the code in one of the following spots:

- A sticker in a service truck cab.
- A laminated sheet in a shop binder, filed by unit number.
- A counter copy at the office for end-of-day paperwork.
- A printed slip in the daily route packet.

Each operator must scan the QR code for the correct equipment and checklist. When you keep central copies, apply the following practices:

- Label each printout with the equipment name or unit number and the checklist name.
- Reprint each code after you rotate a link or change an assignment.
- Discard the old copies after you delete a template, because those QR links stop working.

### Replace a missing or exposed link

To generate a fresh link, open the **Daily Operator Check-In** actions menu, and select **Rotate QR link**. Use this action when the QR dialog reports a missing link, or when a printed code reaches the wrong hands.

::: warning Rotation replaces printed codes
After a rotation, every earlier printed QR code for that assignment stops working. Reprint the code.
:::

## Review the daily ledger

To review and export submissions, complete the following steps:

1. From the sidebar or the mobile **Menu**, under **Shop Tools**, select **Daily Check-Ins**.
2. Select the **Daily Ledger** tab.
3. Filter by date range, equipment, and template. The template filter marks a retired template with **(deleted)**.
4. To export the filtered view, choose **Export**, then **PDF** or **Excel**.

## Example: service truck mileage log

This example collects an operator name and an odometer reading at the end of each day, across a fleet of service trucks. To set up the mileage log, complete the following steps:

1. On **Daily Check-Ins**, clone **Odometer Log** from the starter catalog.
2. Rename the clone for your fleet, for example **Daily Service Truck Mileage**.
3. Confirm that the template captures **Operator name** and **Odometer reading**. Adjust the labels when you need different wording.
4. Select **Assign to equipment**, and select every service truck.
5. For each truck, open the equipment details, and select **View QR code**.
6. Select **Daily check-in: Daily Service Truck Mileage**, and print or download the code.
7. Place each code where the operator ends the day: a cab sticker, an office binder, or an end-of-day packet.

Each evening, the operator scans the truck's code, enters a name and an odometer reading, and submits. At the end of the month, open **Daily Ledger**, filter by date range and equipment, and export to Excel for your mileage records.

::: warning Not a regulated logbook
This log supports audit documentation. The log does not replace a Department of Transportation (DOT) or Federal Motor Carrier Safety Administration (FMCSA) logbook unless your compliance team confirms otherwise.
:::

## Related pages

The following pages cover background and related tasks:

- [Daily Operator Check-Ins](../../concepts/operator-daily-check-ins): how check-ins, public links, and the ledger work.
- [Generate and print an equipment QR code](../equipment/print-equipment-qr): print the authenticated equipment code.
- [Add a piece of equipment](../equipment/add-equipment): create the records that you assign checklists to.
- [Organization roles](../../reference/organization-roles): who holds the Owner and Admin roles.
