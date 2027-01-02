import { repairConfirmedInvoices } from "../quickbooks-export-invoice/work-order-invoice-mirror.ts";
import {
  createClient,
  type SupabaseClient,
} from "npm:@supabase/supabase-js@2.45.0";
import {
  QBO_API_BASE,
  getIntuitTid,
  withMinorVersion,
} from "../_shared/quickbooks-config.ts";
import { beginPaperworkMonitor, consumeSchedulerNonce, type SyncProgress } from "./paperwork-monitor.ts";
import { reportJobSuccess } from "../_shared/better-stack-heartbeat.ts";
import { requireSecret } from "../_shared/require-secret.ts";
import { authorizeServiceRoleRequest } from "../_shared/service-role-auth.ts";
import {
  createErrorResponse,
  createJsonResponse,
  handleCorsPreflightIfNeeded,
  withCorrelationId,
} from "../_shared/supabase-clients.ts";
import { deriveQuickBooksInvoiceStatus, type QuickBooksInvoice } from "../quickbooks-export-invoice/qbo-invoice-payload.ts";
import { isQuickBooksNotFoundError } from "../quickbooks-export-invoice/qbo-invoice-api.ts";
import {
  extractLinkedInvoiceIdsFromPayment,
  fetchPayment,
} from "./payment-linked-invoices.ts";
import { updateMirroredWorkOrders } from "./mirror-work-orders.ts";
import {
  refreshQuickBooksAccessTokenIfNeeded,
  type QuickBooksCredential,
} from "../_shared/quickbooks-token.ts";
import { createRedactedLogStep } from "../_shared/redacted-logger.ts";
import { createInternalErrorResponse } from "../_shared/quickbooks-error-handling.ts";

const FUNCTION_NAME = "quickbooks-sync-invoice-status";
const EVENT_BATCH_SIZE = 25;
const RECONCILE_BATCH_SIZE = 50;

const logStep = createRedactedLogStep("QUICKBOOKS-INVOICE-STATUS");

interface InvoiceEvent {
  id: string;
  organization_id: string;
  realm_id: string;
  entity_name: "Invoice" | "Payment";
  entity_id: string;
  operation: string;
  attempts: number;
}

interface WorkOrderInvoiceRow {
  id: string;
  organization_id: string;
  quickbooks_realm_id: string;
  quickbooks_invoice_id: string;
  invoice_last_attempt_at: string | null;
}

function validateServiceRoleAuth(req: Request, expected: string): boolean {
  return authorizeServiceRoleRequest(req, expected).ok;
}

async function refreshTokenIfNeeded(
  credential: QuickBooksCredential,
  supabaseClient: SupabaseClient,
  clientId: string,
  clientSecret: string,
): Promise<{ accessToken: string; credential: QuickBooksCredential }> {
  const result = await refreshQuickBooksAccessTokenIfNeeded(
    credential,
    supabaseClient,
    clientId,
    clientSecret,
    { returnCredential: true, log: logStep },
  );
  return {
    accessToken: result.accessToken,
    credential: "credential" in result ? result.credential : credential,
  };
}

async function fetchInvoice(
  accessToken: string,
  realmId: string,
  invoiceId: string,
): Promise<{ invoice: QuickBooksInvoice | null; intuitTid: string | null }> {
  const response = await fetch(
    withMinorVersion(`${QBO_API_BASE}/v3/company/${realmId}/invoice/${encodeURIComponent(invoiceId)}`),
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    },
  );
  const intuitTid = getIntuitTid(response);
  if (response.status === 404) {
    return { invoice: null, intuitTid };
  }
  let body: Record<string, unknown> | null = null;
  try {
    body = await response.json();
  } catch {
    // not JSON
  }
  if (body?.Fault && isQuickBooksNotFoundError(response.status, body.Fault)) {
    return { invoice: null, intuitTid };
  }
  if (!response.ok) {
    throw new Error(
      `QuickBooks invoice read failed (${response.status}) (intuit_tid: ${intuitTid ?? "unknown"})`,
    );
  }
  if (!body) {
    throw new Error(
      `QuickBooks invoice read returned empty body (intuit_tid: ${intuitTid ?? "unknown"})`,
    );
  }
  if (body.Fault) {
    throw new Error(
      `QuickBooks invoice read Fault: ${JSON.stringify(body.Fault).substring(0, 300)} (intuit_tid: ${intuitTid ?? "unknown"})`,
    );
  }
  const invoice = body.Invoice as (QuickBooksInvoice & { status?: string }) | undefined;
  if (invoice?.Id && invoice.Id !== invoiceId) throw new Error("QuickBooks returned a different invoice.");
  if (invoice?.status === "Deleted") {
    return { invoice: null, intuitTid };
  }
  if (!invoice || !invoice.Id) {
    throw new Error(
      `QuickBooks invoice read returned no Invoice.Id (intuit_tid: ${intuitTid ?? "unknown"})`,
    );
  }
  return { invoice, intuitTid };
}

async function handleDeletedQuickBooksInvoice(
  supabaseClient: SupabaseClient,
  params: {
    organizationId: string;
    realmId: string;
    invoiceId: string;
    workOrderId?: string;
    eventId?: string;
  },
): Promise<void> {
  const { error } = await supabaseClient.rpc("reflect_invoice", {
    p_org: params.organizationId, p_realm: params.realmId,
    p_invoice: params.invoiceId, p_order: params.workOrderId ?? null,
    p_data: { deleted: true, event: params.eventId },
  });
  if (error) throw new Error(`Failed to clear work order mirror for deleted invoice: ${error.message}`);
}

/** Stable key for a credential entry so the same realm under two orgs never collides. */
function credentialKey(organizationId: string, realmId: string): string {
  return `${organizationId}::${realmId}`;
}

async function loadCredentialsByOrgRealm(
  supabaseClient: SupabaseClient,
  pairs: Array<{ organizationId: string; realmId: string }>,
): Promise<Map<string, QuickBooksCredential>> {
  if (pairs.length === 0) return new Map<string, QuickBooksCredential>();
  const realmIds = Array.from(new Set(pairs.map((p) => p.realmId)));
  const orgIds = Array.from(new Set(pairs.map((p) => p.organizationId)));
  const { data, error } = await supabaseClient
    .from("quickbooks_credentials")
    .select("*")
    .in("realm_id", realmIds)
    .in("organization_id", orgIds);
  if (error) throw error;
  const byKey = new Map<string, QuickBooksCredential>();
  for (const credential of data ?? []) {
    byKey.set(
      credentialKey(credential.organization_id, credential.realm_id),
      credential as QuickBooksCredential,
    );
  }
  return byKey;
}

async function markEvent(
  supabaseClient: SupabaseClient,
  event: Pick<InvoiceEvent, "id" | "organization_id" | "attempts">,
  status: "processed" | "error",
  lastError?: string,
): Promise<void> {
  const { error, count } = await supabaseClient
    .from("quickbooks_invoice_status_events")
    .update({
      status,
      processed_at: status === "processed" ? new Date().toISOString() : null,
      last_error: lastError ? lastError.substring(0, 1000) : null,
    }, { count: "exact" })
    .eq("id", event.id)
    .eq("organization_id", event.organization_id)
    .eq("status", "processing")
    .eq("attempts", event.attempts);

  if (error) {
    logStep("Failed to mark invoice status event", {
      event_id: event.id,
      status,
      error: error.message,
    });
    throw new Error(`Failed to mark invoice status event ${event.id}: ${error.message}`);
  }
  // A stale worker can lose its claim and update zero rows without a PostgREST error.
  if (count !== 1) throw new Error("Invoice event acknowledgement was not confirmed.");
}

/** Atomically claim queued events in Postgres (SKIP LOCKED) so workers cannot duplicate work. */
async function claimInvoiceEvents(supabaseClient: SupabaseClient): Promise<InvoiceEvent[]> {
  const { data, error } = await supabaseClient.rpc("claim_quickbooks_invoice_status_events", {
    p_batch_size: EVENT_BATCH_SIZE,
  });
  if (error) {
    throw new Error(
      typeof error.message === "string" ? error.message : "claim_quickbooks_invoice_status_events failed",
    );
  }
  if (!Array.isArray(data)) throw new Error("Missing invoice event scan.");
  return data;
}

async function processInvoiceEvents(
  supabaseClient: SupabaseClient,
  clientId: string,
  clientSecret: string,
  progress?: SyncProgress,
): Promise<{ processed: number; failed: number }> {
  const typedEvents = await claimInvoiceEvents(supabaseClient);
  const credentialsByKey = await loadCredentialsByOrgRealm(
    supabaseClient,
    typedEvents.map((event) => ({ organizationId: event.organization_id, realmId: event.realm_id })),
  );

  let processed = 0;
  let failed = 0;

  for (const event of typedEvents) {
    // Business-logic block: credential lookup, token refresh, QuickBooks API calls,
    // and work-order mirroring. A failure here marks the event as error so it can be
    // retried on the next run (up to the attempts ceiling).
    try {
      if (event.entity_name === "Invoice" && event.operation?.toLowerCase() === "delete") {
        logStep("Invoice delete event received", { entity_id: event.entity_id });
        await handleDeletedQuickBooksInvoice(supabaseClient, {
          organizationId: event.organization_id,
          realmId: event.realm_id,
          invoiceId: event.entity_id,
          eventId: event.id,
        });
      } else {
        const credential = credentialsByKey.get(credentialKey(event.organization_id, event.realm_id));
        if (!credential) throw new Error("No QuickBooks credentials for event realm and organization");

        const { accessToken, credential: refreshedCredential } = await refreshTokenIfNeeded(credential, supabaseClient, clientId, clientSecret);
        credentialsByKey.set(credentialKey(event.organization_id, event.realm_id), refreshedCredential);

        if (event.entity_name === "Invoice") {
          const { invoice, intuitTid } = await fetchInvoice(accessToken, event.realm_id, event.entity_id);
          logStep("Invoice fetched", { entity_id: event.entity_id, intuit_tid: intuitTid });
          if (!invoice) {
            logStep("Invoice not found in QuickBooks during event processing — treating as deleted", {
              entity_id: event.entity_id,
            });
            await handleDeletedQuickBooksInvoice(supabaseClient, {
              organizationId: event.organization_id,
              realmId: event.realm_id,
              invoiceId: event.entity_id,
            });
          } else {
            await updateMirroredWorkOrders(supabaseClient, {
              organizationId: event.organization_id,
              realmId: event.realm_id,
              invoice,
              operation: event.operation,
            });
          }
        } else if (event.entity_name === "Payment") {
          const { payment, intuitTid: paymentIntuitTid } = await fetchPayment(
          accessToken,
          event.realm_id,
          event.entity_id,
        );
        logStep("Payment fetched", { entity_id: event.entity_id, payment_intuit_tid: paymentIntuitTid });
        const invoiceIds = extractLinkedInvoiceIdsFromPayment(payment);
        if (invoiceIds.length === 0) {
          logStep("Payment has no linked Invoice transactions — skipping as no-op", {
            event_id: event.id,
            entity_id: event.entity_id,
            payment_intuit_tid: paymentIntuitTid,
          });
        }
        for (const invoiceId of invoiceIds) {
          const { invoice, intuitTid } = await fetchInvoice(accessToken, event.realm_id, invoiceId);
          logStep("Payment-linked invoice fetched", { invoice_id: invoiceId, intuit_tid: intuitTid });
          if (invoice) {
            await updateMirroredWorkOrders(supabaseClient, {
              organizationId: event.organization_id,
              realmId: event.realm_id,
              invoice,
            });
          } else {
            logStep("Payment-linked invoice not found in QuickBooks — treating as deleted", {
              invoice_id: invoiceId,
            });
            await handleDeletedQuickBooksInvoice(supabaseClient, {
              organizationId: event.organization_id,
              realmId: event.realm_id,
              invoiceId,
            });
          }
        }
        } else {
          throw new Error(`Unsupported QuickBooks event entity_name: ${(event as InvoiceEvent).entity_name}`);
        }
      }
    } catch (eventError) {
      // Business logic failed. Attempt to persist the error status so the event
      // becomes eligible for retry. If error-status persistence itself fails,
      // log and continue; stale-processing recovery will reclaim the row after
      // the 15-minute window.
      failed += 1;
      progress?.failed(event.organization_id, "A queued QuickBooks change could not be verified.");
      try {
        await markEvent(
          supabaseClient,
          event,
          "error",
          eventError instanceof Error ? eventError.message : String(eventError),
        );
      } catch (markError) {
        logStep("Failed to persist error status for invoice event; row stays in processing", {
          event_id: event.id,
          mark_error: markError instanceof Error ? markError.message : String(markError),
        });
      }
      continue;
    }

    // Business logic succeeded. Mark the event processed in its own try/catch so
    // a transient bookkeeping failure does not re-mark the event as error after
    // side effects have already been applied. The row stays in `processing` and
    // stale-processing recovery will reclaim it after 15 minutes.
    try {
      await markEvent(supabaseClient, event, "processed");
      processed += 1;
      if (event.operation?.toLowerCase() !== "delete") progress?.read(event.organization_id);
    } catch (markError) {
      failed += 1;
      progress?.failed(event.organization_id, "An invoice update awaits confirmation.");
      logStep("Failed to mark invoice event as processed; leaving in processing for stale recovery", {
        event_id: event.id,
        error: markError instanceof Error ? markError.message : String(markError),
      });
    }
  }

  return { processed, failed };
}

async function reconcileOpenInvoices(
  supabaseClient: SupabaseClient,
  clientId: string,
  clientSecret: string,
  progress?: SyncProgress,
): Promise<{ reconciled: number; failed: number }> {
  const { data: rows, error } = await supabaseClient
    .from("work_orders")
    .select("id, organization_id, quickbooks_realm_id, quickbooks_invoice_id, invoice_last_attempt_at")
    .not("quickbooks_invoice_id", "is", null)
    .not("quickbooks_realm_id", "is", null)
    .or("invoice_status.is.null,invoice_status.in.(draft,sent,viewed,partially_paid,overdue)")
    .order("invoice_last_attempt_at", { ascending: true, nullsFirst: true })
    .order("id", { ascending: true })
    .limit(RECONCILE_BATCH_SIZE);

  if (error) throw error;
  if (!Array.isArray(rows)) throw new Error("Missing open invoice scan.");
  const candidates: WorkOrderInvoiceRow[] = rows;
  const credentialsByKey = await loadCredentialsByOrgRealm(
    supabaseClient,
    candidates
      .filter((row) => row.organization_id && row.quickbooks_realm_id)
      .map((row) => ({ organizationId: row.organization_id, realmId: row.quickbooks_realm_id })),
  );

  let reconciled = 0;
  let failed = 0;

  for (const row of candidates) {
    try {
      const credential = credentialsByKey.get(credentialKey(row.organization_id, row.quickbooks_realm_id));
      if (!credential) throw new Error("No QuickBooks credentials for invoice realm and organization");
      const { accessToken, credential: refreshedCredential } = await refreshTokenIfNeeded(credential, supabaseClient, clientId, clientSecret);
      credentialsByKey.set(credentialKey(row.organization_id, row.quickbooks_realm_id), refreshedCredential);
      const { invoice, intuitTid } = await fetchInvoice(
        accessToken,
        row.quickbooks_realm_id,
        row.quickbooks_invoice_id,
      );
      if (!invoice) {
        logStep("Reconcile found invoice deleted in QuickBooks", {
          invoice_id: row.quickbooks_invoice_id,
          work_order_id: row.id,
        });
        await handleDeletedQuickBooksInvoice(supabaseClient, {
          organizationId: row.organization_id,
          realmId: row.quickbooks_realm_id,
          invoiceId: row.quickbooks_invoice_id,
          workOrderId: row.id,
        });
        reconciled += 1;
      } else {
        logStep("Reconcile invoice fetched", {
          invoice_id: row.quickbooks_invoice_id,
          intuit_tid: intuitTid,
        });
        await updateMirroredWorkOrders(supabaseClient, {
          organizationId: row.organization_id,
          realmId: row.quickbooks_realm_id,
          invoice,
          operation: "Reconcile",
        });
        reconciled += 1;
      }
      progress?.read(row.organization_id);
    } catch {
      failed += 1;
      progress?.failed(row.organization_id, "QuickBooks could not verify every open invoice. Check the current connection.");
      const update = supabaseClient
        .from("work_orders")
        .update({
          invoice_sync_error: "Could not confirm the QuickBooks balance. Check the company connection and try again.",
          invoice_last_attempt_at: new Date().toISOString(),
        })
        .eq("id", row.id)
        .eq("organization_id", row.organization_id)
        .eq("quickbooks_invoice_id", row.quickbooks_invoice_id)
        .eq("quickbooks_realm_id", row.quickbooks_realm_id);
      await (row.invoice_last_attempt_at
        ? update.eq("invoice_last_attempt_at", row.invoice_last_attempt_at)
        : update.is("invoice_last_attempt_at", null));
    }
  }

  return { reconciled, failed };
}

const handleInvoiceSync = withCorrelationId(async (req, ctx) => {
  const corsResponse = handleCorsPreflightIfNeeded(req, { useValidatedOrigin: true });
  if (corsResponse) return corsResponse;

  try {
    const clientId = requireSecret("INTUIT_CLIENT_ID", { functionName: FUNCTION_NAME });
    const clientSecret = requireSecret("INTUIT_CLIENT_SECRET", { functionName: FUNCTION_NAME });
    const supabaseUrl = requireSecret("SUPABASE_URL", { functionName: FUNCTION_NAME });
    const serviceRoleKey = requireSecret("SUPABASE_SERVICE_ROLE_KEY", { functionName: FUNCTION_NAME });

    if (req.method !== "POST") return createErrorResponse("Method not allowed", 405, { req });

    const supabaseClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (!validateServiceRoleAuth(req, serviceRoleKey) &&
      !await consumeSchedulerNonce(req, supabaseClient, (reason) => {
        logStep("Scheduler authorization rejected", { reason, correlation_id: ctx.correlationId });
      })
    ) {
      return createErrorResponse("Unauthorized", 401, { req });
    }

    const pendingMirrors = await repairConfirmedInvoices(supabaseClient);
    const progress = await beginPaperworkMonitor({ supabaseClient, secrets: { clientId, clientSecret } });
    const recovered = await progress.recover();
    const eventResult = await processInvoiceEvents(supabaseClient, clientId, clientSecret, progress);
    const reconcileResult = await reconcileOpenInvoices(supabaseClient, clientId, clientSecret, progress);
    await progress.finish();

    const counts = {
      pending_mirrors: pendingMirrors,
      requests_recovered: recovered.recovered,
      requests_unconfirmed: recovered.unresolved,
      events_processed: eventResult.processed,
      events_failed: eventResult.failed,
      invoices_reconciled: reconcileResult.reconciled,
      invoices_failed: reconcileResult.failed,
    };
    // A completed request can still leave work unconfirmed. Keep each failure
    // count distinct in the log and only report a fully successful scan.
    const complete = counts.pending_mirrors === 0 && counts.requests_unconfirmed === 0 &&
      counts.events_failed === 0 && counts.invoices_failed === 0;
    logStep("Sync completed", { ...counts, complete, correlation_id: ctx.correlationId });
    if (complete) await reportJobSuccess(FUNCTION_NAME);

    return createJsonResponse({ success: true, ...counts }, 200, { req });
  } catch (error) {
    return createInternalErrorResponse(error, req, logStep, ctx.correlationId);
  }
});

if (import.meta.main) Deno.serve(handleInvoiceSync);

export const __syncTestables = {
  handleInvoiceSync,
  deriveQuickBooksInvoiceStatus,
  validateServiceRoleAuth,
  updateMirroredWorkOrders,
  refreshTokenIfNeeded,
  extractLinkedInvoiceIdsFromPayment,
  claimInvoiceEvents,
  markEvent,
  processInvoiceEvents,
  reconcileOpenInvoices,
  handleDeletedQuickBooksInvoice,
  fetchInvoice,
  EVENT_BATCH_SIZE,
};
