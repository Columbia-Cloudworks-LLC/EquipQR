import { claimDelivery, requestDigest } from "../_shared/delivery-claim.ts";
import {
  type InvoiceConfirmation,
  type InvoiceDetails,
  InvoiceReviewError,
  type InvoiceService,
} from "./qbo-invoice-review.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import { QBO_ENVIRONMENT } from "../_shared/quickbooks-config.ts";
import type { TeamCustomerMapping } from "./qbo-tax-status.ts";
import type { PreparedInvoiceArtifacts } from "./qbo-export-context.ts";
import type {
  QuickBooksInvoice,
  VerifiedTaxState,
} from "./qbo-invoice-payload.ts";
import { finishInvoice } from "./work-order-invoice-mirror.ts";
import { invoiceMirrorArgs } from "../quickbooks-sync-invoice-status/mirror-work-orders.ts";
import { getClientIpAddress } from "./qbo-work-order-gate.ts";
import {
  createPendingExportLog,
  markExportError,

} from "./qbo-export-log.ts";
import { logInvoiceExportAudit } from "./qbo-invoice-audit.ts";
import {
  createQuickBooksInvoice,
  fetchExistingInvoiceForUpdate,
  updateQuickBooksInvoice,
} from "./qbo-invoice-api.ts";

export interface InvoiceSyncResult {
  invoiceId: string | undefined;
  invoiceNumber: string | undefined;
  syncedInvoice: QuickBooksInvoice | null;
  isUpdate: boolean;
  intuitTid: string | null;
}

export async function syncInvoiceToQuickBooks(
  supabaseClient: SupabaseClient,
  logStep: (step: string, details?: Record<string, unknown>) => void,
  params: {
    req: Request;
    userId: string;
    workOrderId: string;
    organizationId: string;
    realmId: string;
    accessToken: string;
    customerMapping: TeamCustomerMapping;
    confirmation: InvoiceConfirmation;
    savedDetails: InvoiceDetails;
    services: InvoiceService[];
  } & (
    | { prepare: () => Promise<{ artifacts: PreparedInvoiceArtifacts; taxState: VerifiedTaxState }> }
    | { artifacts: PreparedInvoiceArtifacts; taxState: VerifiedTaxState }
  ),
): Promise<InvoiceSyncResult> {
  const { data: existingExport, error: exportHistoryError } =
    await supabaseClient
      .from("quickbooks_export_logs")
      .select("quickbooks_invoice_id")
      .eq("work_order_id", params.workOrderId)
      .eq("organization_id", params.organizationId)
      .eq("realm_id", params.realmId)
      .eq("status", "success")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

  if (exportHistoryError) {
    throw new Error("Failed to load invoice export history");
  }
  if (
    (existingExport?.quickbooks_invoice_id ?? null) !==
      params.confirmation.existing_invoice_id
  ) {
    throw new InvoiceReviewError(
      "Invoice export history changed. Reload and review again.",
    );
  }
  let invoiceId: string | undefined;
  let invoiceNumber: string | undefined;
  let syncedInvoice: QuickBooksInvoice | null = null;
  let isUpdate = false;
  let intuitTid: string | null = null;

  const pending = await supabaseClient.from("mutation_receipts").select("request_key")
    .eq("kind", "qbo").eq("scope_id", params.organizationId).eq("actor_id", params.workOrderId)
    .eq("result->>state", "confirmed").limit(1).maybeSingle();
  if (pending.error) throw pending.error;
  if (pending.data) throw new InvoiceReviewError("Invoice confirmed. Local update pending.");
  const history = await supabaseClient.from("quickbooks_export_logs").select("id,quickbooks_invoice_id")
    .eq("organization_id", params.organizationId).eq("work_order_id", params.workOrderId)
    .eq("realm_id", params.realmId).eq("status","error").eq("error_message", "Invoice was deleted in QuickBooks")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (history.error) throw history.error;
  const key = await requestDigest([QBO_ENVIRONMENT, params.realmId, params.confirmation.source_fingerprint,
    params.confirmation.existing_invoice_id, params.confirmation.existing_sync_token, history.data?.id]);
  const claim = await claimDelivery(supabaseClient, "qbo", params.organizationId, params.workOrderId, key, params.confirmation);
  if (!claim.acquired) {
    throw new InvoiceReviewError("Export already submitted. Refresh to check its status.");
  }
  let dispatched = false;
  let logEntryId: string | undefined;
  try {
    logEntryId = await createPendingExportLog(supabaseClient, {
      organizationId: params.organizationId, workOrderId: params.workOrderId, realmId: params.realmId,
    });
    if (!logEntryId) throw new Error("Failed to record pending invoice export");
    const { artifacts, taxState } = "prepare" in params ? await params.prepare() : params;
    if (existingExport?.quickbooks_invoice_id) {
      logStep("Updating existing invoice", {
        invoiceId: existingExport.quickbooks_invoice_id,
      });

      const existingInvoice = await fetchExistingInvoiceForUpdate(
        params.accessToken,
        params.realmId,
        existingExport.quickbooks_invoice_id,
        logStep,
      );

      if (!existingInvoice) {
        throw new InvoiceReviewError(
          "The invoice was deleted in QuickBooks. Reload and review again to create a new invoice.",
        );
      }

      if (
        existingInvoice.SyncToken !== params.confirmation.existing_sync_token
      ) {
        throw new InvoiceReviewError(
          "The QuickBooks invoice changed since review. Reload and review again.",
        );
      }
      dispatched = true;
      const updateResult = await updateQuickBooksInvoice(
        params.accessToken,
        params.realmId,
        existingInvoice,
        params.customerMapping,
        artifacts,
        taxState,
        params.confirmation,
        logStep,
      );

      syncedInvoice = updateResult.invoice;
      invoiceId = syncedInvoice.Id;
      invoiceNumber = syncedInvoice.DocNumber;
      isUpdate = true;
      intuitTid = updateResult.intuitTid;

      logStep("Invoice updated", {
        invoiceId,
        invoiceNumber,
        intuit_tid: intuitTid,
      });


    } else {
      const latestDeletion = history.data;
      const replacementAttemptKey = latestDeletion
        ? (latestDeletion.quickbooks_invoice_id ?? latestDeletion.id)
        : null;

      dispatched = true;
      const createResult = await createQuickBooksInvoice(
        params.accessToken,
        params.realmId,
        params.workOrderId,
        params.customerMapping,
        artifacts,
        taxState,
        params.confirmation,
        logStep,
        replacementAttemptKey,
      );

      syncedInvoice = createResult.invoice;
      invoiceId = syncedInvoice.Id;
      invoiceNumber = syncedInvoice.DocNumber;
      intuitTid = createResult.intuitTid;

      logStep("Invoice created", {
        invoiceId,
        invoiceNumber,
        intuit_tid: intuitTid,
      });


    }

    if (!syncedInvoice?.Id) throw new Error("Missing QuickBooks confirmation");
    {
      const lineIds: Record<string, string> = {
        ...(isUpdate ? params.savedDetails.qb_line_ids : {}),
        __realm_id: params.realmId,
        __invoice_id: syncedInvoice.Id!,
      };
      if (!isUpdate) {
        const salesLines = syncedInvoice.Line.filter((line) =>
          line.DetailType === "SalesItemLineDetail"
        );
        params.services.forEach((service, index) => {
          if (salesLines[index]?.Id) {
            lineIds[service.key] = salesLines[index].Id!;
          }
        });
      }
      const serviceDates = { ...params.confirmation.service_dates };
      for (const service of params.services) {
        const actual = syncedInvoice.Line.find((line) =>
          line.Id === lineIds[service.key]
        )?.SalesItemLineDetail?.ServiceDate;
        if (actual) serviceDates[service.key] = actual;
      }
      const details = {
        invoice_date: syncedInvoice.TxnDate ?? params.confirmation.invoice_date,
        due_date: syncedInvoice.DueDate ?? params.confirmation.due_date,
        payment_term_id: syncedInvoice.SalesTermRef?.value ?? null,
        service_dates: serviceDates,
        qb_line_ids: lineIds,
      };
      const mirror = invoiceMirrorArgs({
        details,
        workOrderId: params.workOrderId,
        organizationId: params.organizationId,
        realmId: params.realmId,
        invoice: syncedInvoice,
        operation: isUpdate ? "Update" : "Create",
      });
      await claim.finish({ state: "confirmed", log: logEntryId, realm: params.realmId, invoiceId,
        invoiceNumber, intuitTid, isUpdate, data: mirror.p_data });
      try {
        await finishInvoice(supabaseClient, params.organizationId, params.workOrderId, key);
      } catch {
        throw new InvoiceReviewError("Invoice confirmed in QuickBooks. Local update pending.");
      }
    }
    await logInvoiceExportAudit(supabaseClient, logStep, {
      organizationId: params.organizationId, workOrderId: params.workOrderId, actorId: params.userId,
      action: isUpdate ? "UPDATE" : "CREATE", invoiceId, invoiceNumber,
      realmId: params.realmId, ipAddress: getClientIpAddress(params.req),
    });

    logStep("Invoice exported successfully", {
      invoiceId,
      invoiceNumber,
      isUpdate,
      intuit_tid: intuitTid,
      environment: QBO_ENVIRONMENT,
    });


    return { invoiceId, invoiceNumber, syncedInvoice, isUpdate, intuitTid };
  } catch (exportError) {
    if (!dispatched) await claim.release();
    // A confirmed invoice must keep the pending log until finalization.
    if (syncedInvoice?.Id) throw exportError;
    const errorMessage = exportError instanceof Error ? exportError.message : String(exportError);
    await markExportError(supabaseClient, logEntryId, {
      errorMessage,
      intuitTid,
    });
    throw exportError;
  }
}
