import {
  createAdminSupabaseClient,
  createJsonResponse,
  createErrorResponse,
  handleCorsPreflightIfNeeded,
  withCorrelationId,
} from "../_shared/supabase-clients.ts";

const RPC_TIMEOUT_MS = 5_000;

interface DbCheck {
  ok: boolean;
  latency_ms: number;
  error_code?: string;
}

// The default API monitor tracks availability. A separate queue monitor can
// opt into a failing HTTP status without changing public uptime reporting.
const QUEUE_LAG_SECONDS = 15 * 60;
type QueueStatus = "healthy" | "delayed" | "unknown";

interface HealthResponse {
  ok: boolean;
  service: string;
  environment: string;
  checked_at: string;
  checks: { db: DbCheck; queues: { ok: boolean; status: QueueStatus } };
}

function buildHealthResponse(
  dbCheck: DbCheck,
  status: QueueStatus = "unknown",
  requireQueues = false,
): HealthResponse {
  const queues = { ok: status === "healthy", status };
  return {
    ok: dbCheck.ok && (!requireQueues || queues.ok),
    service: "healthcheck",
    environment: Deno.env.get("SUPABASE_ENVIRONMENT") || "production",
    checked_at: new Date().toISOString(),
    checks: { db: dbCheck, queues },
  };
}

async function runDbCheck(
  supabase = createAdminSupabaseClient(),
  timeoutMs = RPC_TIMEOUT_MS,
): Promise<DbCheck> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const start = performance.now();
  try {
    const { data } = await supabase
      .rpc("monitoring_healthcheck")
      .abortSignal(controller.signal)
      .single<{ ok: boolean }>()
      .throwOnError();

    const latency_ms = Math.round(performance.now() - start);

    if (data?.ok !== true) {
      console.error("[HEALTHCHECK] RPC returned no healthy result");
      return { ok: false, latency_ms, error_code: "rpc_failed" };
    }

    return { ok: true, latency_ms };
  } catch (err: unknown) {
    const latency_ms = Math.round(performance.now() - start);
    if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
      console.error("[HEALTHCHECK] timeout: exceeded timeout");
      return { ok: false, latency_ms, error_code: "timeout" };
    }
    console.error("[HEALTHCHECK] rpc_failed:", err instanceof Error ? err.message : "RPC error");
    return { ok: false, latency_ms, error_code: "rpc_failed" };
  } finally {
    clearTimeout(timer);
  }
}

// Exact ages and archive counts stay in the restricted RPC. Never include
// queue names, depths, message details or database errors in the response.
async function runQueueCheck(
  supabase = createAdminSupabaseClient(),
  timeoutMs = RPC_TIMEOUT_MS,
): Promise<QueueStatus> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const { data, error } = await supabase.rpc("monitoring_queue_health").abortSignal(controller.signal);
    if (error || !Array.isArray(data) || data.length !== 2) return "unknown";
    let delayed = false;
    for (const name of ["notifications", "exports"]) {
      const row = data.find((row) => row?.queue_name === name);
      const age = row?.oldest_visible_age_seconds;
      if (age === null) continue;
      if (!Number.isSafeInteger(age) || age < 0) return "unknown";
      if (age > QUEUE_LAG_SECONDS) delayed = true;
    }
    return delayed ? "delayed" : "healthy";
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
}

export const __testables = { buildHealthResponse, runDbCheck, runQueueCheck };

Deno.serve(withCorrelationId(async (req, _ctx) => {
  const corsResponse = handleCorsPreflightIfNeeded(req);
  if (corsResponse) return corsResponse;

  if (req.method !== "GET") {
    return createErrorResponse("Method not allowed", 405);
  }

  const checkQueues = new URL(req.url).searchParams.get("check") === "queues";
  const client = createAdminSupabaseClient();
  const [dbCheck, queues] = await Promise.all([runDbCheck(client), runQueueCheck(client)]);
  const body = buildHealthResponse(dbCheck, queues, checkQueues);
  return createJsonResponse(body, body.ok ? 200 : 503);
}));
