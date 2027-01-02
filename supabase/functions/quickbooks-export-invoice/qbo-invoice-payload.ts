import {
  QBO_INVOICE_CUSTOM_FIELD_DEFINITION_IDS,
  QBO_NON_TAXABLE_TAX_CODE_REF,
  QBO_TAXABLE_TAX_CODE_REF,
} from "../_shared/quickbooks-config.ts";
import { buildPMInvoiceDescription, buildPartsLineDescription } from "./qbo-invoice-lines.ts";
import type {
  PreventativeMaintenanceInvoiceRow,
  WorkOrderCost,
  InvoiceSalesLines,
  WorkOrderData,
  WorkOrderNote,
} from "./qbo-invoice-lines.ts";

export interface WorkOrderStatusEvent {
  id: string;
  old_status: string | null;
  new_status: string;
  changed_at: string;
  reason: string | null;
}

export type QuickBooksInvoiceStatus =
  | "draft"
  | "sent"
  | "viewed"
  | "paid"
  | "partially_paid"
  | "overdue"
  | "voided";

export interface QuickBooksInvoice {
  sparse?: boolean;
  SalesTermRef?: { value: string; name?: string } | null;
  AllowOnlineCreditCardPayment?: boolean;
  AllowOnlineACHPayment?: boolean;
  Id?: string;
  SyncToken?: string;
  MetaData?: { LastUpdatedTime?: string };
  CustomerRef: { value: string };
  Line: InvoiceSalesLines;
  CustomField?: Array<{
    DefinitionId: string;
    Name?: string;
    Type?: "StringType";
    StringValue: string;
  }>;
  PrivateNote?: string;
  CustomerMemo?: { value: string };
  DocNumber?: string;
  TxnDate?: string;
  DueDate?: string;
  BillEmail?: { Address?: string };
  TxnTaxDetail?: {
    TotalTax?: number;
  };
  Balance?: number;
  TotalAmt?: number;
  EmailStatus?: string;
}

export interface VerifiedTaxState {
  isTaxExempt: boolean | null;
  verified: boolean;
  source: "quickbooks" | "cache" | "unconfirmed";
  /**
   * Customer PrimaryEmailAddr captured during the QuickBooks customer lookup.
   * Only present when the lookup succeeded (`source === "quickbooks"`).
   */
  customerPrimaryEmail?: string | null;
}

/**
 * QuickBooks does not auto-fill BillEmail on API-created invoices even when
 * the customer record has a primary email, which forces manual email entry at
 * "Review and send" time. Seed it from the customer lookup, but never clobber
 * a BillEmail that already exists on the invoice (the user may have edited it
 * in QuickBooks between exports).
 */
export function applyCustomerBillEmail(
  invoice: QuickBooksInvoice,
  customerPrimaryEmail: string | null | undefined,
  existingBillEmail?: QuickBooksInvoice["BillEmail"] | null,
): QuickBooksInvoice {
  if (existingBillEmail?.Address?.trim()) {
    return { ...invoice, BillEmail: { Address: existingBillEmail.Address } };
  }
  const email = customerPrimaryEmail?.trim();
  if (email) {
    return { ...invoice, BillEmail: { Address: email } };
  }
  return invoice;
}

export function buildCustomerMemo(
  workOrder: WorkOrderData,
  notes: WorkOrderNote[],
  _statusEvents: WorkOrderStatusEvent[],
  context?: { pm: PreventativeMaintenanceInvoiceRow | null; costs: WorkOrderCost[] },
): string {
  const publicNotes = notes.filter((note) => !note.is_private);
  const technician = publicNotes.at(-1)?.author_name?.trim() || "Technician";
  const sections = [
    workOrder.description?.trim() || workOrder.title?.trim(),
    context?.pm ? buildPMInvoiceDescription(context.pm, "", technician) : "",
    ...publicNotes.map((note) => note.content),
  ];
  const parts = context?.costs.filter((cost) =>
    !!cost.inventory_item_id || !/^Labor(\s|$|-)/i.test(cost.description.trim())
  ) ?? [];
  if (parts.length > 0) sections.push(buildPartsLineDescription(parts));

  // Keep a finding once even when it was copied from PM notes into public notes.
  const seen = new Set<string>();
  const content = sections.flatMap((section) => (section || "").split(/\r?\n/))
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      const key = line.replace(/\s+/g, " ").toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).join("\n");
  const maxLength = 3900;
  if (content.length <= maxLength) return content;
  const suffix = "\n… (see work order for remaining details)";
  const available = content.slice(0, maxLength - suffix.length);
  const lastBreak = available.lastIndexOf("\n");
  return (lastBreak > available.length / 2 ? available.slice(0, lastBreak) : available.trimEnd()) + suffix;
}

export function getMachineHoursCustomFieldValue(
  workOrder: WorkOrderData,
  notes: WorkOrderNote[],
): string {
  const intakeHours = workOrder.equipment_working_hours_at_creation;
  const checkoutEntry = [...notes]
    .reverse()
    .find((note) => note.machine_hours !== null && note.machine_hours !== undefined);
  const checkoutHours = checkoutEntry?.machine_hours ?? null;

  if (intakeHours !== null && checkoutHours !== null) {
    return `Intake ${intakeHours} / Checkout ${checkoutHours}`;
  }
  if (intakeHours !== null) {
    return `Intake ${intakeHours}`;
  }
  if (checkoutHours !== null) {
    return `Checkout ${checkoutHours}`;
  }
  return "N/A";
}

export function buildInvoiceCustomFields(
  workOrder: WorkOrderData,
  notes: WorkOrderNote[],
): NonNullable<QuickBooksInvoice["CustomField"]> {
  const makeModelValue = [workOrder.equipment?.manufacturer, workOrder.equipment?.model]
    .filter(Boolean)
    .join(" ")
    .trim() || workOrder.equipment?.name || "N/A";

  return [
    {
      DefinitionId: QBO_INVOICE_CUSTOM_FIELD_DEFINITION_IDS.makeModel,
      Type: "StringType",
      Name: "Make/Model",
      StringValue: makeModelValue,
    },
    {
      DefinitionId: QBO_INVOICE_CUSTOM_FIELD_DEFINITION_IDS.serial,
      Type: "StringType",
      Name: "Serial",
      StringValue: workOrder.equipment?.serial_number || "N/A",
    },
    {
      DefinitionId: QBO_INVOICE_CUSTOM_FIELD_DEFINITION_IDS.machineHours,
      Type: "StringType",
      Name: "Machine Hours",
      StringValue: getMachineHoursCustomFieldValue(workOrder, notes),
    },
  ];
}

export function applyInvoiceTaxState(
  lines: InvoiceSalesLines,
  taxState: VerifiedTaxState,
): InvoiceSalesLines {
  if (taxState.isTaxExempt === true) {
    return lines.map((line) => ({
      ...line,
      SalesItemLineDetail: {
        ...line.SalesItemLineDetail,
        TaxCodeRef: { value: QBO_NON_TAXABLE_TAX_CODE_REF },
      },
    }));
  }

  if (taxState.isTaxExempt === false && QBO_TAXABLE_TAX_CODE_REF) {
    return lines.map((line) => ({
      ...line,
      SalesItemLineDetail: {
        ...line.SalesItemLineDetail,
        TaxCodeRef: { value: QBO_TAXABLE_TAX_CODE_REF },
      },
    }));
  }

  return lines;
}

export function applyTransactionTaxState(
  invoice: QuickBooksInvoice,
  taxState: VerifiedTaxState,
): QuickBooksInvoice {
  if (taxState.isTaxExempt !== true) return invoice;
  return {
    ...invoice,
    TxnTaxDetail: {
      ...(invoice.TxnTaxDetail ?? {}),
      TotalTax: 0,
    },
  };
}

const toNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

export function amountToCents(value: unknown): number | null {
  const dollars = toNumber(value);
  return dollars === null ? null : Math.round(dollars * 100);
}

export function deriveQuickBooksInvoiceStatus(
  invoice: Pick<QuickBooksInvoice, "Balance" | "TotalAmt" | "EmailStatus" | "DueDate">,
  operation?: string,
  now: Date = new Date(),
): QuickBooksInvoiceStatus {
  const normalizedOperation = operation?.toLowerCase();
  if (normalizedOperation === "void" || normalizedOperation === "voided" || normalizedOperation === "delete") {
    return "voided";
  }

  const balanceCents = amountToCents(invoice.Balance);
  const totalCents = amountToCents(invoice.TotalAmt);

  if (balanceCents === null || totalCents === null) {
    const emailStatusFallback = invoice.EmailStatus?.toLowerCase();
    return emailStatusFallback === "emailsent" ? "sent" : "draft";
  }

  if (balanceCents <= 0 && totalCents > 0) {
    return "paid";
  }

  if (totalCents > 0 && balanceCents > 0 && balanceCents < totalCents) {
    return "partially_paid";
  }

  if (invoice.DueDate) {
    const dueDate = new Date(`${invoice.DueDate}T23:59:59Z`);
    if (!Number.isNaN(dueDate.getTime()) && dueDate < now) {
      return "overdue";
    }
  }

  const emailStatus = invoice.EmailStatus?.toLowerCase();
  if (emailStatus === "emailsent") {
    return "sent";
  }

  return "draft";
}

export const __payloadTestables = {
  applyCustomerBillEmail,
  applyInvoiceTaxState,
  applyTransactionTaxState,
  amountToCents,
  buildCustomerMemo,
  buildInvoiceCustomFields,
  deriveQuickBooksInvoiceStatus,
  getMachineHoursCustomFieldValue,
};
