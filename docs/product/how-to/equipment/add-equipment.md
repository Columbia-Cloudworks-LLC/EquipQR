---
title: "Add a piece of equipment"
description: "Create an equipment record, assign the record to a team, and set the initial status and location."
lastReviewed: 2026-12-28
personas: ["admin","owner","manager","technician"]
requirement: "Owners and Admins can add any equipment. Managers and Technicians can add equipment to teams they belong to."
---

# Add a piece of equipment

**For:** Admin, Owner, Manager, Technician  
**Last reviewed:** 2026-12-28

::: info Requires
Owners and Admins can add any equipment. Managers and Technicians can add equipment to the teams that they belong to.
:::

An equipment record holds a machine's identity, team, status, and location. The team assignment decides who can see the machine, edit the record, and run work orders against the machine.

<GuidePlayer guide="how-add-equipment" />

## Create the record

To add one piece of equipment, complete the following steps:

1. From the sidebar or the mobile **Menu**, select **Equipment**. The list shows every machine that your teams give you access to.
2. Choose **Add Equipment**, then **Add Single Equipment** if a menu opens. On a phone, tap **Add equipment**.
3. Enter the basic information:

   | Field | What to enter |
   | --- | --- |
   | **Name** | A descriptive name, for example "Excavator #42". |
   | **Make** and **Model** | The manufacturer and model, for example Caterpillar 336F. |
   | **Serial Number** | The serial number, which warranty claims and parts lookup depend on. |

4. Select the team that services the machine. Only Owners and Admins can create equipment without a team.
5. Choose an initial status, such as **Active** or **Inactive**.
6. Review the details and save the new machine.

EquipQR opens the detail page for the new equipment.

## Record ownership and use

In **Ownership and classification**, choose **Customer-owned** or the shop's intended use. If ownership is unclear, choose **Unconfirmed**. Select the equipment class separately. Ownership leaves the assigned team, billing customer, and service status unchanged.

To change these details later, open the machine and choose **Edit classification**. Select **Save classification**. To check the dated history, choose **View changes**. When you copy a machine, check ownership for the new unit. Only its equipment class carries over from this section.

To [record a purchase or sale](./acquire-and-sell-equipment), open **Acquisition & resale** on a shop machine. Receipt locks the machine’s identity and equipment class. You can still change its intended use while you own the machine. Complete the sale to transfer ownership.

## Set the location

To set where the equipment appears on the map, use the location card on the equipment detail page. The card lets you set an assigned address, capture live GPS coordinates, or preview the team and scan location sources.

On a phone, expand **Location & map** first. If the map shows **Map unavailable**, check the address below it and choose **Retry** when you have a connection. The walkthrough shows the source controls with the map offline.

<GuidePlayer guide="location-desktop" mobile="location-mobile" />

## Start a new shop

Owners and admins can follow **Get your shop started** on the dashboard with **All teams** selected. Add a machine and print a QR label. Scan the label while online. The checklist counts a recorded scan.

Select **Close your first work order**. The link opens an existing job or starts one for your machine. The checklist disappears after the first completed job.

## Find a machine or part

Select **Search shop** in the top bar or press **Ctrl+K** on Windows or **Command+K** on Mac. Enter at least two characters. Try part of a serial number, a unit number, a work order title or a part number. Use an asterisk between fragments such as `1R*750`.

Search includes all teams you can access in this organization. Inventory results require parts access. Owners and admins can also look up customers by name and open linked teams and machines.

## Attach or read a PDF

For a title, bill of sale, insurance certificate, or payoff letter, use [Private documents](../administration/track-private-documents). A shop Owner or Admin can request a missing file and set a due date.

On the equipment details page, open **Manuals and documents**. Owners and admins can choose a document type, select a PDF up to 25 MB and choose **Attach PDF**. To remove a file, select the trash icon and confirm **Remove PDF**.

Owners, admins and the assigned service crew can download an attached PDF from the machine or the signed-in QR page. Files require a connection. Viewers and requestors cannot read them. Documents stay private to the shop when you release a tag.

## Review requests from a QR scan

Owners and admins can open **QR access requests** on the machine or in **Organization** → **Members**. Pending requests expire after 30 days.

Check the verified email address and the machine. Confirm the person's identity with the customer. Assign any unassigned machine to the correct customer team first.

Select **Review access** and check the team. Approval gives the person access to **every machine on that team**. A Viewer can read service records. A Requestor can also request service.

To add the person to the team, select **Approve access**. To turn down a request, choose **Decline** and confirm. Existing roles stay the same.

If the customer or assigned team changes, ask the person to scan again and submit a new request. A person can send one request per machine each day.

## Find a released machine

Choose **Equipment** → **Filter** → **Released archive**. Open a machine. You can see your shop's records and the service history you released. The normal fleet list and **Out of Service** filter omit released machines. Use **Inactive** for a machine your shop still tracks.

When you schedule or confirm a release, you can choose **Include PM inspection counts**. The passport and PDF then show how many items received each rating, including recommendations for repairs and unsafe conditions. Checklist text, notes and prices stay private. Earlier releases do not change.

## Related pages

The following pages cover the next tasks for a new record:

- [Generate and print an equipment QR code](./print-equipment-qr): label the machine.
- [Set the equipment display image](./set-equipment-display-image): pick the photo for cards and lists.
- [Bulk edit equipment](./bulk-edit-equipment): change many existing records at once.
- [Location sources and maps](../../concepts/location-sources-and-maps): how EquipQR picks the location that the map shows.
