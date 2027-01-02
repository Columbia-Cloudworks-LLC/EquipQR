import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";

import {
  QBO_ENVIRONMENT,
} from "../_shared/quickbooks-config.ts";
import {
  amountToCents,
  deriveQuickBooksInvoiceStatus,
  type QuickBooksInvoice,
} from "../quickbooks-export-invoice/qbo-invoice-payload.ts";
import { deriveInvoiceMirrorTimestamps } from "../_shared/quickbooks-invoice-mirror-flags.ts";

// Only publish a pair of explicit provider amounts. Balance can fall after a
// payment, and a missing tax field cannot establish that no tax was due.
function providerCents(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const scaled = value * 100;
  const result = Math.round(scaled);
  if (result > 2_147_483_647 || Math.abs(scaled - result) > 0.000001) return null;
  return result;
}

function confirmedAmounts(invoice: QuickBooksInvoice) {
  const totalCents = providerCents(invoice.TotalAmt);
  const taxCents = providerCents(invoice.TxnTaxDetail?.TotalTax);
  if (invoice.sparse || taxCents === null || totalCents === null || taxCents > totalCents) return {};
  return { totalCents, taxCents };
}

export function invoiceMirrorArgs(params: {
    organizationId: string;
    realmId: string;
    invoice: QuickBooksInvoice;
    operation?: string;
    workOrderId?: string;
    details?: Record<string, unknown>;
  }) {
  if (!params.invoice.Id) throw new Error("Missing confirmed invoice ID");
  const now = new Date();
  const invoiceStatus = deriveQuickBooksInvoiceStatus(params.invoice, params.operation, now);
  const { shouldSetSent, shouldSetPaid, timestamp } = deriveInvoiceMirrorTimestamps(params.invoice, invoiceStatus, now);
  return {
    p_org: params.organizationId, p_realm: params.realmId,
    p_invoice: params.invoice.Id, p_order: params.workOrderId ?? null,
    p_data: {
      revision: params.invoice.SyncToken, modified: params.invoice.MetaData?.LastUpdatedTime,
      number: params.invoice.DocNumber, environment: QBO_ENVIRONMENT, status: invoiceStatus,
      ...confirmedAmounts(params.invoice),
      balance: amountToCents(params.invoice.Balance), due: params.invoice.DueDate,
      sent: shouldSetSent ? timestamp : null, paid: shouldSetPaid ? timestamp : null,
      details: params.details,
    },
  };
}

export async function updateMirroredWorkOrders(
  supabaseClient: SupabaseClient, params: Parameters<typeof invoiceMirrorArgs>[0],
): Promise<number> {
  if (!params.invoice.Id) return 0;
  const { data, error } = await supabaseClient.rpc("reflect_invoice", invoiceMirrorArgs(params));
  if (error) throw error;
  return Number(data);
}
