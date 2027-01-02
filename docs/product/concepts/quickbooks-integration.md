---
title: "QuickBooks integration"
description: "How EquipQR and QuickBooks Online share responsibility for customers and invoices."
---

# QuickBooks integration

The QuickBooks integration creates unsent invoices in QuickBooks Online from completed work orders. They affect accounting when created. Review each invoice in QuickBooks before sending it to a customer.

## Which system owns which data

Each system stays the source of truth for its own data:

| Data | Source of truth |
| --- | --- |
| Itemized inventory and labor detail | EquipQR |
| Customers, tax status, and payment terms | QuickBooks Online |
| Final invoice edits, delivery, and payment | QuickBooks Online |

An unsent invoice carries summarized billing lines from the work order costs: one line for billable labor and one line for parts and other costs. The private note on the invoice holds the full itemized breakdown.

## What EquipQR can access

When an Owner or Admin connects a QuickBooks company, EquipQR receives the following access:

- Read access to customers, items, invoices, and payments.
- Write access for unsent invoices.
- Permission to create a missing product or service item that an invoice needs.

EquipQR does not touch payroll or banking.

## How the connection stays alive

EquipQR refreshes its short-lived QuickBooks access in the background. The longer-lived refresh grant lasts about 100 days. When the grant lapses, the connection health indicator in the top bar turns red, and an admin connects again from the **Integrations** page.

## How teams map to customers

EquipQR represents each external customer as a team. Invoice export needs a QuickBooks customer on that team. An admin links the QuickBooks customer on the team's **Customer account** card, and a linked team shows a **QuickBooks synced** badge in the **Teams** list.

## What an export requires

EquipQR offers the export only when all the following conditions hold:

- The work order has **Completed** status.
- The work order's equipment belongs to a team.
- That team maps to a QuickBooks customer.
- The person exporting from a work order is an owner or an admin with QuickBooks access.

## Finished paperwork

An owner can enable **Finished paperwork** from the dashboard. The owner selects the teams and gives each employee permission to add machines, record stock use, or create unsent invoices. These permissions apply only to the paperwork screen. They do not let the employee change the QuickBooks connection.

The employee can copy a slip or import a CSV as drafts. A draft does not change inventory or create an invoice. Before confirming an invoice, the employee reviews the billing customer, QuickBooks company, service date, charges, and proposed stock changes. The receipt shows the invoice number and tax. Sending the invoice and collecting payment are separate steps.

When a purchase order is missing, the employee can hold the bill and record confirmed parts use. If QuickBooks does not confirm an invoice, check the original request before trying again.

## Related pages

The following pages give the steps and the field mapping:

- [Connect QuickBooks](../how-to/integrations/connect-quickbooks): authorize the integration.
- [Map teams to QuickBooks customers](../how-to/integrations/map-teams-to-quickbooks-customers): link a team to a customer.
- [Export a work order to QuickBooks](../how-to/integrations/export-work-order-to-quickbooks): create an unsent invoice.
- [QuickBooks invoice mapping](../reference/quickbooks-invoice-mapping): where each work order field appears on the invoice.
