import {
  type InvoiceConfirmation,
  InvoiceReviewError,
  invoiceSourceFingerprint,
  loadInvoiceReviewContext,
  mergeInvoiceLines,
  updateBlockingReason,
  validateConfirmation,
} from "./qbo-invoice-review.ts";
import { handlePaperwork } from "./qbo-paperwork.ts";
import { getInvoiceServiceDescriptors } from "./qbo-invoice-lines.ts";
import { QBO_ENVIRONMENT } from "../_shared/quickbooks-config.ts";
import {
  createErrorResponse,
  requireBearerUserJsonUnauthorized,
} from "../_shared/supabase-clients.ts";
import type { QuickBooksHandlerContext } from "../_shared/quickbooks-serve.ts";
import {
  type QuickBooksCredential,
  refreshQuickBooksAccessTokenIfNeeded,
} from "../_shared/quickbooks-token.ts";
import type { WorkOrderData } from "./qbo-invoice-lines.ts";
import {
  loadAdminOrganizationIds,
  loadWorkOrderForExport,
  verifyQuickBooksManagePermission,
} from "./qbo-work-order-gate.ts";
import { resolveTeamCustomerMapping } from "./qbo-customer-resolve.ts";
import {
  confirmCustomerTaxStatus,
  TaxStatusUnconfirmedError,
} from "./qbo-tax-status.ts";
import {
  buildPreparedInvoiceArtifacts,
  loadWorkOrderExportContext,
} from "./qbo-export-context.ts";
import { syncInvoiceToQuickBooks } from "./qbo-invoice-sync.ts";
import { logUnexpectedHandlerError } from "../_shared/quickbooks-error-handling.ts";

export async function handleQuickBooksExportInvoice(
  context: QuickBooksHandlerContext,
  logStep: (step: string, details?: Record<string, unknown>) => void,
): Promise<Response> {
  const { req, ctx, corsHeaders, secrets, supabaseClient } = context;

  try {
    const { clientId, clientSecret } = secrets;

    const authResult = await requireBearerUserJsonUnauthorized(
      req,
      supabaseClient,
      corsHeaders,
    );
    if (authResult instanceof Response) {
      return authResult;
    }
    const { user } = authResult;

    let body: {
      work_order_id?: string;
      review_work_order_id?: string;
      action?: "review" | "export" | "paperwork_review" | "paperwork_export" | "paperwork_check" | "paperwork_readiness"
        | "paperwork_setup_review" | "paperwork_setup_confirm";
      confirmation?: InvoiceConfirmation;
    };
    try {
      body = await req.json();
    } catch {
      return createErrorResponse("Invalid JSON body", 400, { req });
    }
    if (
      body?.action === "paperwork_review" ||
      body?.action === "paperwork_export" ||
      body?.action === "paperwork_check" ||
      body?.action === "paperwork_readiness" ||
      body?.action === "paperwork_setup_review" ||
      body?.action === "paperwork_setup_confirm"
    ) {
      return await handlePaperwork(context, user.id, body);
    }

    // New review clients omit the legacy export identifier so old deployments
    // reject them safely. Accept the earlier review shape during rolling updates.
    const work_order_id = body.action === "review"
      ? body.review_work_order_id ?? body.work_order_id
      : body.work_order_id;

    if (!work_order_id) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "work_order_id is required",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    logStep("Loading work order", { workOrderId: work_order_id });

    const { orgIds: userOrgIds, error: membershipError } =
      await loadAdminOrganizationIds(
        supabaseClient,
        user.id,
      );

    if (membershipError) {
      logStep("Error fetching user memberships", { error: membershipError });
      return new Response(
        JSON.stringify({
          success: false,
          error: "Failed to verify user permissions",
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (userOrgIds.length === 0) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "You must be an admin or owner to export invoices",
        }),
        {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const { workOrder, error: woError, notFound } =
      await loadWorkOrderForExport(
        supabaseClient,
        work_order_id,
        userOrgIds,
      );

    if (!workOrder) {
      if (notFound) {
        logStep("Work order not found");
        return createErrorResponse("Work order not found", 404, { req });
      }

      logStep("Error loading work order", { error: woError });
      return createErrorResponse("Failed to load work order", 500, { req });
    }

    const organizationId = workOrder.organization_id as string;

    // The database keeps this flag on for all orders owned by Finished Paperwork.
    // They can only be invoiced through its single-dispatch receipt above.
    if (workOrder.quickbooks_sync_excluded === true) {
      logStep("Work order is excluded from QuickBooks sync");
      return new Response(
        JSON.stringify({
          success: false,
          error:
            "This work order is excluded from direct export. For finished paperwork, check its receipt on the desk.",
        }),
        {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const { allowed, error: qbPermError } =
      await verifyQuickBooksManagePermission(
        supabaseClient,
        user.id,
        organizationId,
      );

    if (qbPermError) {
      logStep("Error checking QuickBooks permission", { error: qbPermError });
      return new Response(
        JSON.stringify({
          success: false,
          error: "Failed to verify user permissions",
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if (!allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "You do not have permission to export invoices to QuickBooks",
        }),
        {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const equipmentTeamId = (workOrder.equipment as { team_id?: string } | null)
      ?.team_id;

    if (!equipmentTeamId) {
      return new Response(
        JSON.stringify({
          success: false,
          error:
            `Work order's equipment must be assigned to a team to export to QuickBooks (Work Order ID: ${work_order_id})`,
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const customerMapping = await resolveTeamCustomerMapping(
      supabaseClient,
      logStep,
      {
        workOrderId: work_order_id,
        equipmentTeamId,
        organizationId,
      },
    );

    if (!customerMapping) {
      return new Response(
        JSON.stringify({
          success: false,
          error:
            "Team does not have a QuickBooks customer mapping. Please map the team to a QuickBooks customer first.",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    logStep("Customer mapping found", {
      customerId: customerMapping.quickbooks_customer_id,
      displayName: customerMapping.display_name,
    });

    const { data: credentials, error: credError } = await supabaseClient
      .from("quickbooks_credentials")
      .select("*")
      .eq("organization_id", organizationId)
      .single();

    if (credError || !credentials) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "QuickBooks is not connected",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    if ((credentials.environment && credentials.environment !== QBO_ENVIRONMENT) ||
      (workOrder.quickbooks_invoice_id && (workOrder.quickbooks_realm_id !== credentials.realm_id ||
        workOrder.quickbooks_invoice_environment !== QBO_ENVIRONMENT))) {
      return Response.json({
        success: false, error: "Check the original QuickBooks company and environment before exporting this invoice.",
      }, { status: 409, headers: corsHeaders });
    }

    const exportContext = await loadWorkOrderExportContext(
      supabaseClient,
      work_order_id,
      organizationId,
    );

    const proposed = getInvoiceServiceDescriptors(
      exportContext.costs,
      exportContext.notes,
      {
        workOrder,
        pm: exportContext.pmRow,
      },
    );
    // Check the exact export, including labor inferred from technician notes,
    // before contacting QuickBooks. Both review and dispatch pass through here.
    const { data: scopeAllowed, error: scopeError } = await supabaseClient.rpc(
      "paperwork_invoice",
      {
        p_action: "ticket_scope",
        p_org: organizationId,
        p_id: work_order_id,
        p_actor: user.id,
        p_data: {
          realmId: credentials.realm_id,
          customerId: customerMapping.quickbooks_customer_id,
          subtotalCents: proposed.reduce(
            (sum, line) => sum + Math.round(line.amount * 100),
            0,
          ),
          lines: exportContext.costs.map((cost) => ({
            id: cost.id,
            description: cost.description,
            quantity: cost.quantity,
            cents: cost.unit_price_cents,
            part: cost.inventory_item_id ?? null,
          })),
        },
      },
    );
    if (
      scopeError || !scopeAllowed ||
      (scopeAllowed.basis !== "ticket" &&
        !(scopeAllowed.basis === "estimate" &&
          typeof scopeAllowed.approvalKey === "string" && scopeAllowed.approvalKey))
    ) {
      throw new InvoiceReviewError(
        "Check repair approval in Work Order Costs. Verify the payer and enter any additional labor as a saved charge before invoicing.",
      );
    }

    const reconciled = scopeAllowed.basis === "estimate";
    if (reconciled) exportContext.approvalKey = scopeAllowed.approvalKey;
    const services = reconciled
      ? getInvoiceServiceDescriptors(exportContext.costs, exportContext.notes, {
        workOrder,
        pm: exportContext.pmRow,
        useSavedLabor: true,
      })
      : proposed;

    const { accessToken } = await refreshQuickBooksAccessTokenIfNeeded(
      credentials as QuickBooksCredential,
      supabaseClient,
      clientId,
      clientSecret,
      { log: logStep },
    );

    const reviewContext = await loadInvoiceReviewContext(
      supabaseClient,
      accessToken,
      credentials.realm_id,
      work_order_id,
      organizationId,
      customerMapping.quickbooks_customer_id,
      logStep,
    );
    const sourceFingerprint = await invoiceSourceFingerprint({
      workOrder,
      exportContext,
      customerId: customerMapping.quickbooks_customer_id,
      services,
    });
    const blockingReason = updateBlockingReason(
      reviewContext.existing,
      reviewContext.saved,
      services,
      credentials.realm_id,
      reconciled,
    );
    if (body.action === "review") {
      const existing = reviewContext.existing;
      return new Response(
        JSON.stringify({
          success: true,
          environment: QBO_ENVIRONMENT,
          source_fingerprint: sourceFingerprint,
          saved_details: reviewContext.hasSavedDetails
            ? reviewContext.saved
            : null,
          terms: reviewContext.terms,
          customer_term_id: reviewContext.customerTermId,
          existing_invoice: existing
            ? {
              id: existing.Id,
              sync_token: existing.SyncToken,
              invoice_date: existing.TxnDate ?? null,
              due_date: existing.DueDate ?? null,
              payment_term_id: existing.SalesTermRef?.value ?? null,
            }
            : null,
          services: services.map((service) => {
            const line = existing?.Line.find((line) =>
              line.Id === reviewContext.saved.qb_line_ids[service.key]
            );
            return {
              ...service,
              service_date: line?.SalesItemLineDetail?.ServiceDate ??
                reviewContext.saved.service_dates[service.key] ?? null,
              quantity: line?.SalesItemLineDetail?.Qty ?? service.quantity,
              unit_price: line?.SalesItemLineDetail?.UnitPrice ??
                service.unit_price,
              amount: line?.Amount ?? service.amount,
            };
          }),
          blocking_reason: blockingReason,
          approval_checked: reconciled,
          was_deleted: reviewContext.wasDeleted ?? false,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (body.action !== "export") {
      throw new InvoiceReviewError(
        "Review and confirm invoice details before exporting.",
      );
    }
    if (blockingReason) throw new InvoiceReviewError(blockingReason);
    if (body.confirmation?.source_fingerprint !== sourceFingerprint) {
      throw new InvoiceReviewError(
        "Work order billing details changed since review. Reload and review the invoice again.",
      );
    }
    const confirmation = validateConfirmation(
      body.confirmation,
      reviewContext.existing,
      services,
      reviewContext.terms,
      reconciled,
    );

    const prepare = async () => {
      const taxState = await confirmCustomerTaxStatus(supabaseClient, logStep, {
        accessToken,
        realmId: credentials.realm_id,
        organizationId,
        customerMapping,
      });

      const artifacts = await buildPreparedInvoiceArtifacts(
        accessToken,
        credentials.realm_id,
        workOrder,
        exportContext,
        taxState,
        confirmation.service_dates,
      );

      artifacts.invoiceLines = mergeInvoiceLines(
        artifacts.invoiceLines,
        services,
        reviewContext.existing,
        reviewContext.saved,
        confirmation,
        credentials.realm_id,
      );
      return { artifacts, taxState };
    };
    const { invoiceId, invoiceNumber, isUpdate } =
      await syncInvoiceToQuickBooks(
        supabaseClient,
        logStep,
        {
          req,
          userId: user.id,
          workOrderId: work_order_id,
          organizationId,
          realmId: credentials.realm_id,
          accessToken,
          customerMapping,
          prepare,
          confirmation,
          savedDetails: reviewContext.saved,
          services,
        },
      );

    return new Response(
      JSON.stringify({
        success: true,
        invoice_id: invoiceId,
        invoice_number: invoiceNumber,
        is_update: isUpdate,
        environment: QBO_ENVIRONMENT,
        message: isUpdate
          ? `Invoice ${invoiceNumber} updated successfully`
          : `Invoice ${invoiceNumber} created successfully`,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (error) {
    logUnexpectedHandlerError(error, logStep, ctx.correlationId);

    if (
      error instanceof TaxStatusUnconfirmedError ||
      error instanceof InvoiceReviewError
    ) {
      return createErrorResponse(error.message, 409, { req });
    }

    return createErrorResponse("An internal error occurred", 500, { req });
  }
}
