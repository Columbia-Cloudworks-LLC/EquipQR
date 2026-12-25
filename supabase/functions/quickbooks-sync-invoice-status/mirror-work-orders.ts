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

export async function updateMirroredWorkOrders(
  supabaseClient: SupabaseClient,
  params: {
    organizationId: string;
    realmId: string;
    invoice: QuickBooksInvoice;
    operation?: string;
    workOrderId?: string;
    details?: Record<string, unknown>;
  },
): Promise<number> {
  if (!params.invoice.Id) return 0;
  const now = new Date();
  const invoiceStatus = deriveQuickBooksInvoiceStatus(params.invoice, params.operation, now);
  const { shouldSetSent, shouldSetPaid, timestamp } = deriveInvoiceMirrorTimestamps(params.invoice, invoiceStatus, now);
  const { data, error } = await supabaseClient.rpc("reflect_invoice", {
    p_org: params.organizationId, p_realm: params.realmId,
    p_invoice: params.invoice.Id, p_order: params.workOrderId ?? null,
    p_data: {
      revision: params.invoice.SyncToken, modified: params.invoice.MetaData?.LastUpdatedTime,
      number: params.invoice.DocNumber, environment: QBO_ENVIRONMENT, status: invoiceStatus,
      balance: amountToCents(params.invoice.Balance), due: params.invoice.DueDate,
      sent: shouldSetSent ? timestamp : null, paid: shouldSetPaid ? timestamp : null,
      details: params.details,
    },
  });
  if (error) throw error;
  return Number(data);
}
