import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import {
  buildInvoiceLines,
  buildPrivateNote,
  type PreventativeMaintenanceInvoiceRow,
  type WorkOrderCost,
  type WorkOrderData,
  type WorkOrderNote,
} from "./qbo-invoice-lines.ts";
import {
  applyInvoiceTaxState,
  buildCustomerMemo,
  buildInvoiceCustomFields,
  type VerifiedTaxState,
  type WorkOrderStatusEvent,
} from "./qbo-invoice-payload.ts";

export interface WorkOrderExportContext {
  approvalKey?: string;
  costs: WorkOrderCost[];
  notes: WorkOrderNote[];
  statusHistory: WorkOrderStatusEvent[];
  pmRow: PreventativeMaintenanceInvoiceRow | null;
}

export async function loadWorkOrderExportContext(
  supabaseClient: SupabaseClient,
  workOrderId: string,
  organizationId: string,
): Promise<WorkOrderExportContext> {
  const { data, error } = await supabaseClient.rpc("invoice_snapshot", {
    p_org: organizationId, p_job: workOrderId,
  });
  if (error) throw error;
  if (!data || !Array.isArray(data.costs) || !Array.isArray(data.notes) ||
      !Array.isArray(data.statusHistory) || !("pmRow" in data)) {
    throw new Error("Incomplete work order invoice data");
  }
  return data;
}

export interface PreparedInvoiceArtifacts {
  invoiceLines: Awaited<ReturnType<typeof buildInvoiceLines>>;
  privateNote: string;
  customerMemo: string;
  customFields: ReturnType<typeof buildInvoiceCustomFields>;
}

export async function buildPreparedInvoiceArtifacts(
  accessToken: string,
  realmId: string,
  workOrder: WorkOrderData,
  context: WorkOrderExportContext,
  taxState: VerifiedTaxState,
  serviceDates: Record<string, string> = {},
): Promise<PreparedInvoiceArtifacts> {
  const notesTyped = context.notes;
  const publicNotesText = notesTyped
    .filter((n) => !n.is_private)
    .map((n) => n.content)
    .join("\n");

  let invoiceLines = await buildInvoiceLines(
    accessToken,
    realmId,
    context.costs,
    notesTyped,
    {
      workOrder,
      pm: context.pmRow,
      useSavedLabor: !!context.approvalKey,
      publicNotesText,
      serviceDates,
    },
  );
  if (invoiceLines.length === 0) {
    throw new Error("No billable line items were found for this work order.");
  }
  invoiceLines = applyInvoiceTaxState(invoiceLines, taxState);
  const privateNote = buildPrivateNote(
    workOrder,
    context.notes,
    context.costs,
  );
  const customerMemo = buildCustomerMemo(
    workOrder,
    context.notes,
    context.statusHistory,
    { pm: context.pmRow, costs: context.costs },
  );
  const customFields = buildInvoiceCustomFields(
    workOrder,
    context.notes,
  );

  return {
    invoiceLines,
    privateNote,
    customerMemo,
    customFields,
  };
}
