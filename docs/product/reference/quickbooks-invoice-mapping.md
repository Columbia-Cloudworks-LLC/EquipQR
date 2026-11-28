---
title: "QuickBooks invoice mapping"
description: "Where each piece of work order data appears on the QuickBooks Online draft invoice."
lastReviewed: 2026-09-21
personas: ["admin","owner"]
---

# QuickBooks invoice mapping

**For:** Admin, Owner  
**Last reviewed:** 2026-09-21

When you export a completed work order, EquipQR creates a draft invoice in QuickBooks Online. The following table lists where each piece of work order data appears on the draft:

| Work order data | Location in QuickBooks |
| --- | --- |
| Labor cost lines | One **Labor** service line with the summed amount. |
| All other cost lines | One **Parts** line with the summed amount. |
| Performed preventative maintenance (PM) | A separate **PM — service name** line with quantity 1 and an initial unit price of $0. |
| PM findings, public notes, and parts detail | The customer memo. The memo leaves out the internal status timeline. |
| Service date | The date on the matching service line, when the QuickBooks form turns on **Service date**. |
| Invoice date | The invoice billing and accounting date. |
| Payment terms and due date | The customer payment terms and the payment deadline. |
| Full cost breakdown and private notes | The private note, which the customer cannot see. |
| Equipment make, model, serial number, and hours | An invoice custom field. |
| Work order ID and dates | The memo on the statement, which stays hidden. |
| Customer tax status | Sales tax. QuickBooks calculates the tax and respects a tax-exempt customer. |

## Invoice defaults

EquipQR applies the following defaults to every draft:

| Setting | Default |
| --- | --- |
| Invoice state | Draft. EquipQR never calls the QuickBooks send action. |
| Online payments | Turned off, so that you can review the draft first. |
| PM unit price | $0, so that you can enter your standard rate in QuickBooks. |
| Labor and parts amounts | The amounts from the work order costs. |

## Related pages

The following pages use this mapping:

- [Export a work order to QuickBooks](../how-to/integrations/export-work-order-to-quickbooks): create, review, and update a draft invoice.
- [QuickBooks integration](../concepts/quickbooks-integration): how EquipQR and QuickBooks Online share responsibility.
