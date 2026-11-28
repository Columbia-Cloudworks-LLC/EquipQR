---
title: "Daily Operator Check-Ins"
description: "How operator checklists, public QR links, and the append-only daily ledger work together."
lastReviewed: 2026-07-06
personas: ["owner", "admin"]
---

# Daily Operator Check-Ins

**For:** Organization Owner, Admin  
**Last reviewed:** 2026-07-06

A Daily Operator Check-In is a short checklist that an equipment operator submits by scanning a QR code. The operator needs no EquipQR account. Owners and Admins configure the checklists and review the results under **Operations**, then **Daily Check-Ins**.

## What check-ins provide

Daily Operator Check-Ins give your organization the following capabilities:

- Custom checklist templates with sections, required items, and captured data fields.
- Starter templates, such as **Odometer Log**, that you clone and adapt for your fleet.
- Flexible assignment: one checklist on many machines, or several checklists on one machine.
- A public QR link for each assignment.
- An append-only **Daily Ledger** that you export to PDF or Excel for audit documentation.

## Who manages check-ins

The organization role decides who manages check-ins:

| Role | Access |
| --- | --- |
| Owner or Admin | Creates templates, assigns checklists, generates and rotates QR links, reviews the ledger, and exports. |
| Manager or Technician | Cannot manage templates or assignments. Still views the equipment records that the role already reaches. |

## Two kinds of QR code

EquipQR keeps the public check-in link separate from the authenticated equipment link:

| QR code type | Route | Who scans |
| --- | --- | --- |
| Daily operator check-in | `/qr/operator-check-in/{token}` | An operator, without an account. |
| Authenticated equipment scan | `/qr/equipment/{id}` | A signed-in technician. |

EquipQR generates a random token for each assignment and never derives the token from the equipment ID. Nobody can guess a check-in link from an equipment link.

Because the check-in code needs no account, you can keep the code away from the machine, for example in a cab or an office binder. The authenticated equipment code works best on or near the machine, where technicians need the record.

## One machine, several checklists

One machine can carry several checklists. For example, an excavator can have a pre-shift safety walkaround and a weekly grease and fluid check. Each assignment has its own QR code, and the operator scans the code for the checklist at hand.

## What a submission does

When an operator scans a check-in code, the public page loads the assigned template and the equipment context. The operator completes the required data fields and checklist items, then submits.

The following rules protect each submission:

- **Insert only.** An operator cannot edit an earlier ledger row.
- **Abuse protection.** hCaptcha, when your deployment configures the service, and server-side rate limits guard the public form.
- **Optional location.** EquipQR captures a GPS position only when your organization enables scan location collection and the template includes a **GPS location** field. A submission still succeeds when the operator denies location permission.

## What deletion does

When you delete or deactivate a template, EquipQR disables its assignments, and its QR links stop working. The ledger keeps every submission that the template already collected.

## Compliance limits

EquipQR records support safety and audit documentation. The records do not certify compliance with the Occupational Safety and Health Administration (OSHA), the Department of Transportation (DOT), the Federal Motor Carrier Safety Administration (FMCSA), or any other regulator. Treat exports as supplemental evidence next to your organization's official compliance program.

## Related pages

The following pages cover setup and roles:

- [Set up Daily Operator Check-Ins](../how-to/administration/set-up-operator-daily-check-ins): build a template, assign the template, print codes, and review the ledger.
- [Organization roles](../reference/organization-roles): who holds the Owner and Admin roles.
