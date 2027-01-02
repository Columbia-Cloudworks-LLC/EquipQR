---
title: "Generate and print an equipment QR code"
description: "Produce a durable sticker that opens the equipment record when someone scans the code."
lastReviewed: 2026-12-16
personas: ["admin","owner","manager","technician"]
---

# Generate and print an equipment QR code

**For:** Admin, Owner, Manager, Technician  
**Last reviewed:** 2026-12-16

Each equipment record has a QR code that opens the record. Print the code as a sticker and attach the sticker to the machine.

## Print the code

To print or download the QR code, complete the following steps:

1. Open the equipment record from the **Equipment** list, or scan the existing QR code.
2. Select **QR Code** on desktop or tap the QR icon on a phone in the equipment header. EquipQR shows the QR code at full size.
3. When the dialog shows a **QR code type** menu, select the code that you need:

   | Code type | What a scan opens |
   | --- | --- |
   | **Equipment scan (authenticated)** | The signed-in equipment record. |
   | **Daily check-in: {template name}** | The public operator form for that checklist assignment. The operator needs no account. |

4. Select **Download**. Open the saved code on your phone or computer and print it at the size you need.

The **QR code type** menu appears only when the equipment has Daily Operator Check-In assignments. When EquipQR prompts you, generate the daily check-in link on the equipment record first, then return to print. See [Set up Daily Operator Check-Ins](../administration/set-up-operator-daily-check-ins).

<GuidePlayer guide="qrprint-desktop" mobile="qrprint-mobile" />

## Attach the sticker

Apply the following guidance when you place the sticker:

- Pick a spot that technicians reach safely without removing panels. The operator cab and an access door suit most machines.
- Laminate outdoor stickers, or print on weatherproof label stock. A lightly scratched code still scans.

## Related pages

The following page covers the scan itself:

- [Scan an equipment QR code from your phone](../field-work/scan-equipment-qr): open a record with your phone's camera.
