/**
 * Process Export Job Edge Function (#1193)
 *
 * Invoked by queue-worker for each message on the `exports` pgmq queue.
 * Recheck scope before creating the file and again before completion. Use the
 * service role to fetch org-scoped rows (minimal columns), build CSV, upload
 * to the private export-results bucket, and update export_request_log.
 *
 * Auth: service role only (same contract as queue-worker).
 */

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import {
  createErrorResponse,
  createJsonResponse,
  verifyOrgAdmin,
} from "../_shared/supabase-clients.ts";
import { serveServiceRolePostWorker } from "../_shared/service-role-post-preamble.ts";
import {
  buildExportStoragePath,
  EXPORT_RESULTS_BUCKET,
  isAsyncExportReportType,
  logExportJobStep,
  parseExportJobMessage,
  type ExportJobMessage,
} from "../_shared/export-job.ts";
import { fetchReportRows } from "../_shared/reports/fetch-rows.ts";
import { buildReportCsv } from "../_shared/reports/format-csv.ts";
import {
  asReportDataClient,
  type FleetReportType,
} from "../_shared/reports/types.ts";

const FUNCTION_NAME = "process-export-job";
const EXPORT_LEASE_MS = 60_000; // pgmq visibility timeout in queue-worker
const MAX_EXPORT_ATTEMPTS = 5;

type ExportResult =
  | { ok: true; rowCount: number; error?: never }
  | { ok: false; error: string; retry?: boolean; rowCount?: never };

function retryLater(error: string): ExportResult {
  return { ok: false, retry: true, error };
}

type ExportQueryError = { message: string } | null;

/** Chainable PostgREST-style builder used by the worker (stub-friendly, no `any`). */
export type ExportJobQueryBuilder = {
  select: (columns: string) => ExportJobQueryBuilder;
  eq: (column: string, value: unknown) => ExportJobQueryBuilder;
  in: (column: string, values: unknown[]) => ExportJobQueryBuilder;
  not: (column: string, operator: string, value: unknown) => ExportJobQueryBuilder;
  order: (
    column: string,
    options?: { ascending?: boolean },
  ) => ExportJobQueryBuilder;
  limit: (count: number) => ExportJobQueryBuilder;
  ilike: (column: string, pattern: string) => ExportJobQueryBuilder;
  gte: (column: string, value: unknown) => ExportJobQueryBuilder;
  lte: (column: string, value: unknown) => ExportJobQueryBuilder;
  update: (values: Record<string, unknown>) => ExportJobQueryBuilder;
  insert: (
    values: Record<string, unknown>,
  ) => PromiseLike<{ error: ExportQueryError }>;
  maybeSingle: () => PromiseLike<{
    data: Record<string, unknown> | null;
    error: ExportQueryError;
  }>;
  then: PromiseLike<{
    data: Record<string, unknown>[] | null;
    error: ExportQueryError;
  }>["then"];
};

/** Minimal admin client surface used by the worker (keeps tests stub-friendly). */
export type ExportJobAdminClient = {
  from: (table: string) => ExportJobQueryBuilder;
  rpc?: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  storage: {
    from: (bucket: string) => {
      download?: (path: string) => Promise<{ data: Blob | null; error: ExportQueryError }>;
      upload: (
        path: string,
        bytes: Uint8Array,
        opts?: { contentType?: string; upsert?: boolean },
      ) => Promise<{ error: { message: string } | null }>;
    };
  };
};

function asUuidArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const ids = value.filter(
    (v): v is string => typeof v === "string" && v.length > 0,
  );
  return ids;
}

/**
 * Resolve work-order team scope for the async worker.
 * Missing/invalid accessibleTeamIds is only allowed for org admins (re-checked via DB).
 */
export async function resolveWorkOrderExportTeamScope(
  adminClient: ExportJobAdminClient,
  userId: string,
  organizationId: string,
  payloadTeamIds: unknown,
): Promise<{ ok: true; teamIds: string[] | null } | { ok: false; error: string }> {
  const parsed = asUuidArray(payloadTeamIds);
  const isAdmin = await verifyOrgAdmin(
    adminClient as unknown as SupabaseClient,
    userId,
    organizationId,
  );

  if (isAdmin) {
    return { ok: true, teamIds: parsed };
  }

  if (!parsed || parsed.length === 0) {
    return {
      ok: false,
      error:
        "Work-order export missing accessibleTeamIds for non-admin job owner",
    };
  }

  return { ok: true, teamIds: parsed };
}

function validateServiceRoleAuth(req: Request): boolean {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return false;
  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== "bearer") {
    return false;
  }
  const expected = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return expected !== undefined && parts[1] === expected;
}

function asStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const cols = value.filter((v): v is string => typeof v === "string" && v.length > 0);
  return cols.length > 0 ? cols : fallback;
}

export async function processExportJobPayload(
  adminClient: ExportJobAdminClient,
  payload: Record<string, unknown>,
): Promise<ExportResult> {
  const message = parseExportJobMessage(payload);
  if (!message) {
    return { ok: false, error: "Invalid export job payload" };
  }

  if (!isAsyncExportReportType(message.report_type)) {
    return { ok: false, error: `Unsupported report type: ${message.report_type}` };
  }

  const { data: logRow, error: logError } = await adminClient
    .from("export_request_log")
    .select("id, status, started_at, request_payload, organization_id, user_id, report_type")
    .eq("id", message.export_log_id)
    .maybeSingle();

  if (logError) return retryLater(logError.message);
  if (!logRow) return { ok: false, error: "Export log not found" };

  // Defense-in-depth: queue message must match the authoritative log row.
  if (
    logRow.organization_id !== message.organization_id ||
    logRow.user_id !== message.user_id ||
    logRow.report_type !== message.report_type
  ) {
    return {
      ok: false,
      error: "Export job message does not match export_request_log row",
    };
  }

  if (logRow.status === "completed") {
    logExportJobStep("already-completed", { export_log_id: message.export_log_id });
    return { ok: true, rowCount: 0 };
  }

  if (logRow.status !== "processing" && logRow.status !== "pending") {
    return { ok: false, error: "Export is no longer pending" };
  }

  // Claim the exact state we read. A redelivery can take over an expired
  // lease, but only that lease may publish a result or record a failure.
  const now = Date.now();
  if (logRow.status === "processing" && typeof logRow.started_at === "string" &&
      now - Date.parse(logRow.started_at) < EXPORT_LEASE_MS) {
    return retryLater("Export is still processing");
  }
  let claim = adminClient.from("export_request_log")
    .update({
      status: "processing",
      started_at: new Date(now).toISOString(),
      completed_at: null,
      error_message: null,
    })
    .eq("id", message.export_log_id)
    .eq("organization_id", message.organization_id)
    .eq("status", logRow.status);
  if (logRow.status === "processing") claim = claim.eq("started_at", logRow.started_at);
  const { data: lease, error: claimError } = await claim.select("started_at").maybeSingle();
  if (claimError || typeof lease?.started_at !== "string") {
    return retryLater(claimError?.message ?? "Export claimed by another worker");
  }
  const startedAt = lease.started_at;

  const requestPayload = (logRow.request_payload ?? {}) as Record<string, unknown>;
  const filters = (requestPayload.filters ?? {}) as Record<string, unknown>;
  const dateRange = (filters.dateRange ?? {}) as { from?: string; to?: string };

  try {
    return await runExportAndStore(adminClient, message, requestPayload, filters, dateRange, startedAt);
  } catch (err) {
    const messageText = err instanceof Error ? err.message : String(err);
    const attempt = typeof payload.delivery_attempt === "number" ? payload.delivery_attempt : 1;
    const retry = attempt < MAX_EXPORT_ATTEMPTS &&
      /timeout|timed out|network|fetch failed|ECONNRESET|temporarily unavailable/i.test(messageText);
    const { data, error } = await finishAttempt(adminClient, message, startedAt, retry
      ? { status: "pending", started_at: null, completed_at: null, error_message: null }
      : { status: "failed", completed_at: new Date().toISOString(), error_message: messageText });
    if (error || !data) return retryLater(error?.message ?? "Export lease changed");
    return { ok: false, retry, error: messageText };
  }
}

function finishAttempt(
  client: ExportJobAdminClient,
  message: ExportJobMessage,
  startedAt: string,
  values: Record<string, unknown>,
) {
  return client.from("export_request_log").update(values)
    .eq("id", message.export_log_id)
    .eq("organization_id", message.organization_id)
    .eq("status", "processing")
    .eq("started_at", startedAt)
    .select("id")
    .maybeSingle();
}

async function storeCsv(client: ExportJobAdminClient, path: string, bytes: Uint8Array) {
  // Downloads are authorized for one fixed path per job. Never overwrite
  // that path from a stale upload. A retry after an uncertain upload may
  // reuse the object only if it matches the newly authorized CSV exactly.
  const bucket = client.storage.from(EXPORT_RESULTS_BUCKET);
  const { error } = await bucket.upload(path, bytes, {
    contentType: "text/csv; charset=utf-8",
    upsert: false,
  });
  if (!error) return;
  if (!bucket.download || !/already exists|duplicate/i.test(error.message)) throw new Error(error.message);
  const existing = await bucket.download(path);
  if (existing.error || !existing.data) throw new Error(existing.error?.message ?? "Could not read export");
  const saved = new Uint8Array(await existing.data.arrayBuffer());
  if (saved.length !== bytes.length || !bytes.every((byte, index) => byte === saved[index])) {
    throw new Error("Stored export differs from current report");
  }
}

async function runExportAndStore(
  adminClient: ExportJobAdminClient,
  message: ExportJobMessage,
  requestPayload: Record<string, unknown>,
  filters: Record<string, unknown>,
  dateRange: { from?: string; to?: string },
  startedAt: string,
): Promise<ExportResult> {
  const defaultColumns = message.report_type === "equipment"
    ? ["name", "manufacturer", "model", "serial_number", "status", "location", "team_name"]
    : ["title", "status", "priority", "assignee_name", "team_name", "equipment_name", "created_date"];
  const columns = asStringArray(requestPayload.columns, defaultColumns);

  let accessibleTeamIds: string[] | undefined;
  if (message.report_type === "work-orders") {
    const scope = await resolveWorkOrderExportTeamScope(
      adminClient,
      message.user_id,
      message.organization_id,
      requestPayload.accessibleTeamIds,
    );
    if (!scope.ok) {
      throw new Error(scope.error);
    }
    accessibleTeamIds = scope.teamIds ?? undefined;
  }

  async function checkScope() {
    const permission = await adminClient.rpc?.("authorized_export_path", {
      p_job_id: message.export_log_id, p_user_id: message.user_id, p_download: false,
    });
    if (permission?.error) throw new Error("Export permission check temporarily unavailable");
    if (!permission?.data) throw new Error("Export permission no longer active");
  }
  await checkScope();
  const rows = await fetchReportRows(asReportDataClient(adminClient), {
    reportType: message.report_type as FleetReportType,
    organizationId: message.organization_id,
    filters: {
      status: typeof filters.status === "string" ? filters.status : undefined,
      teamId: typeof filters.teamId === "string" ? filters.teamId : undefined,
      location: typeof filters.location === "string" ? filters.location : undefined,
      priority: typeof filters.priority === "string" ? filters.priority : undefined,
      dateRange,
    },
    columns,
    accessibleTeamIds,
    exportJobId: message.export_log_id,
  });

  const built = buildReportCsv(message.report_type as FleetReportType, rows, columns);

  const storagePath = buildExportStoragePath(
    message.organization_id,
    message.user_id,
    message.export_log_id,
  );

  await storeCsv(adminClient, storagePath, new TextEncoder().encode(built.csvContent));
  await checkScope();

  const { data: completed, error: completedError } = await finishAttempt(adminClient, message, startedAt, {
    status: "completed",
    row_count: built.rowCount,
    completed_at: new Date().toISOString(),
    result_storage_path: storagePath,
    result_url: null,
    error_message: null,
  });
  if (completedError || !completed) return retryLater(completedError?.message ?? "Export lease changed");

  try {
    await adminClient.from("notifications").insert({
      organization_id: message.organization_id,
      user_id: message.user_id,
      type: "export_ready",
      title: "Export ready",
      message: `Your ${message.report_type.replace("-", " ")} export is ready to download.`,
      data: {
        export_log_id: message.export_log_id,
        report_type: message.report_type,
        row_count: built.rowCount,
      },
      is_global: false,
    });
  } catch (notifyErr) {
    logExportJobStep("notify-failed", {
      export_log_id: message.export_log_id,
      error: notifyErr instanceof Error ? notifyErr.message : String(notifyErr),
    });
  }

  logExportJobStep("completed", {
    export_log_id: message.export_log_id,
    row_count: built.rowCount,
  });

  return { ok: true, rowCount: built.rowCount };
}

if (import.meta.main) {
  serveServiceRolePostWorker(FUNCTION_NAME, async (req, ctx, { supabaseUrl, serviceRoleKey }) => {

    if (!validateServiceRoleAuth(req)) {
      logExportJobStep("auth-rejected", { correlation_id: ctx.correlationId });
      return createErrorResponse("Unauthorized", 401);
    }

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return createErrorResponse("Invalid JSON body", 400);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }) as unknown as ExportJobAdminClient;

    const result = await processExportJobPayload(adminClient, body);
    if (!result.ok) {
      const permanent = !result.retry;
      return createJsonResponse(
        { success: false, permanent, error: result.error },
        permanent ? 200 : 500,
      );
    }

    return createJsonResponse({
      success: true,
      rowCount: result.rowCount ?? 0,
    });
  });
}
