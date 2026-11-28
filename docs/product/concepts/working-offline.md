---
title: "Working offline"
description: "What EquipQR saves on your device, what you can do without a signal, and how your changes sync."
personas: ["all"]
---

# Working offline

**For:** Everyone

EquipQR keeps working when your phone or computer has no signal. While you have a connection, EquipQR saves a copy of your data on the device. Without a connection, EquipQR shows that copy, stores each change that you make, and sends the changes when the connection returns.

## What EquipQR saves on your device

While you are connected, EquipQR saves the following data and refreshes the copy every six hours:

- The full record of every machine that you can access.
- The preventative maintenance (PM) checklist templates.
- Your work order list, plus the full record and PM checklist of each open work order.
- The costs on your work orders.
- Your inventory.
- Your teams.
- The equipment list, the work order list, the dashboard, and the team lists that you loaded.

The saved copy stays available for 14 days without a connection. An offline banner tells you when EquipQR last saved the copy, or that EquipQR has not saved a copy yet.

## What you can do offline

You can perform the following work with no signal:

| Area | Offline actions |
| --- | --- |
| The app | Open or reload EquipQR and see your saved data, without a new sign-in. |
| QR scans | Scan a machine and use the scan page: report an issue, start a PM, update hours, and add a note with photos. |
| Equipment | Open any machine, search and filter the list, create equipment, and change a machine's team or PM template. |
| Work orders | Create a work order, then accept, assign, start, pause, complete, or cancel a work order. Complete a PM checklist. |
| Parts | Add a part from inventory to a work order. EquipQR saves the cost line and the stock change together. |
| Inventory | Add an item, edit an item, and add or take stock. |
| Teams | Open the **Teams** page, use every team picker, and create a team. |

A record that you create offline works right away. For example, you can put equipment in a team that has not synced yet, or count stock on an item that has not synced yet.

## What needs a connection

The following information comes only from the server, so EquipQR cannot show the information offline:

- Which parts fit a piece of equipment. Offline, the part picker lists all saved inventory.
- The compatibility rules and linked equipment on the inventory edit form. EquipQR leaves both unchanged when you save offline.

## How your changes sync

EquipQR shows each offline change on screen right away and saves the change on the device. When the connection returns, EquipQR sends the changes for you.

The following rules govern the sync:

- EquipQR has no limit on the number of saved changes. A large backlog syncs in batches of 50.
- A dropped connection during the sync does not mark a change as failed. EquipQR sends the change again on the next sync.
- A change that the sync did not finish, for example because you closed the app, syncs the next time.
- Two open tabs never send the same change twice.
- An offline scan keeps the time of the real scan and carries a mark that you recorded the scan offline.
- A photo that does not upload stays on the device and uploads on the next sync, onto the same note.
- A cost line and its stock change sync together, so EquipQR never takes stock without the cost.

After your changes sync, EquipQR refreshes the saved copy right away.

## Related pages

The following page gives the steps for a job without a signal:

- [Work without a signal](../how-to/field-work/work-without-a-signal.md): prepare your device, work offline, and confirm the sync.
