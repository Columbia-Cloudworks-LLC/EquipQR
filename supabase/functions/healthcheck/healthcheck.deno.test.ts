import { assertEquals } from "jsr:@std/assert@1";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { __testables } from "./index.ts";

// ---------------------------------------------------------------------------
// buildHealthResponse – healthy path
// ---------------------------------------------------------------------------

Deno.test("buildHealthResponse returns ok:true when db check passes", () => {
  const result = __testables.buildHealthResponse({
    ok: true,
    latency_ms: 12,
  });

  assertEquals(result.ok, true);
  assertEquals(result.service, "healthcheck");
  assertEquals(typeof result.checked_at, "string");
  assertEquals(result.checks.db.ok, true);
  assertEquals(result.checks.db.latency_ms, 12);
  assertEquals(result.checks.db.error_code, undefined);
});

// ---------------------------------------------------------------------------
// buildHealthResponse – unhealthy path
// ---------------------------------------------------------------------------

Deno.test("buildHealthResponse returns ok:false with error_code when db check fails", () => {
  const result = __testables.buildHealthResponse({
    ok: false,
    latency_ms: 5000,
    error_code: "timeout",
  });

  assertEquals(result.ok, false);
  assertEquals(result.service, "healthcheck");
  assertEquals(result.checks.db.ok, false);
  assertEquals(result.checks.db.error_code, "timeout");
});

// ---------------------------------------------------------------------------
// Response shape stability – both healthy and unhealthy have same top-level keys
// ---------------------------------------------------------------------------

Deno.test("healthy and unhealthy responses share the same top-level keys", () => {
  const healthy = __testables.buildHealthResponse({ ok: true, latency_ms: 5 });
  const unhealthy = __testables.buildHealthResponse({
    ok: false,
    latency_ms: 99,
    error_code: "rpc_failed",
  });

  const healthyKeys = Object.keys(healthy).sort();
  const unhealthyKeys = Object.keys(unhealthy).sort();
  assertEquals(healthyKeys, unhealthyKeys);

  const healthyDbKeys = Object.keys(healthy.checks.db).sort();
  const unhealthyDbKeys = Object.keys(unhealthy.checks.db)
    .filter((k) => k !== "error_code")
    .sort();
  assertEquals(healthyDbKeys, unhealthyDbKeys);
});

function testClient(fetch: typeof globalThis.fetch) {
  return createClient("https://healthcheck.test", "test-key", {
    global: { fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

Deno.test("runDbCheck requests one health row and accepts a true boolean", async () => {
  const client = testClient((input, init) => {
    assertEquals(String(input), "https://healthcheck.test/rest/v1/rpc/monitoring_healthcheck");
    assertEquals(new Headers(init?.headers).get("accept"), "application/vnd.pgrst.object+json");
    return Promise.resolve(Response.json({ ok: true, checked_at: new Date().toISOString() }));
  });
  const result = await __testables.runDbCheck(client);
  assertEquals(result.ok, true);
  assertEquals(result.error_code, undefined);
});

Deno.test("runDbCheck reports unsuccessful or malformed responses as rpc_failed", async () => {
  for (const response of [
    Response.json({ ok: false }),
    Response.json({ ok: "false" }),
    Response.json({ message: "unavailable" }, { status: 503 }),
  ]) {
    const result = await __testables.runDbCheck(testClient(() => Promise.resolve(response)));
    assertEquals(result.ok, false);
    assertEquals(result.error_code, "rpc_failed");
  }
});

Deno.test("runDbCheck aborts a stalled PostgREST request and reports timeout", async () => {
  const client = testClient((_input, init) => {
    const signal = init?.signal;
    if (!signal) return Promise.reject(new Error("Missing RPC abort signal"));
    return new Promise<Response>((_resolve, reject) => {
      signal.throwIfAborted();
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });
  const result = await __testables.runDbCheck(client, 25);
  assertEquals(result.ok, false);
  assertEquals(result.error_code, "timeout");
});

Deno.test("queue lag is report-only by default and actionable for the separate queue monitor", async () => {
  for (const name of ["notifications", "exports"]) {
    for (const age of [null, 899, 900, 901]) {
      const client = testClient((input) => {
        assertEquals(String(input), "https://healthcheck.test/rest/v1/rpc/monitoring_queue_health");
        return Promise.resolve(Response.json(["exports", "notifications"].map((queue_name) => ({
          queue_name, oldest_visible_age_seconds: name === queue_name ? age : null, archived_24h: 123,
        }))));
      });
      const status = await __testables.runQueueCheck(client);
      const db = { ok: true, latency_ms: 5 };
      const report = __testables.buildHealthResponse(db, status);
      assertEquals(report.ok, true);
      assertEquals(report.checks.queues, { ok: age !== 901, status: age === 901 ? "delayed" : "healthy" });
      assertEquals(__testables.buildHealthResponse(db, status, true).ok, age !== 901);
      assertEquals(__testables.buildHealthResponse({ ...db, ok: false }, status, true).ok, false);
    }
  }
});

Deno.test("missing, invalid or timed-out queue metrics cannot look healthy", async () => {
  const row = { queue_name: "exports", oldest_visible_age_seconds: null };
  for (const rows of [null, [], [row], [row, row], [row, { queue_name: "notifications" }]]) {
    const result = await __testables.runQueueCheck(testClient(() => Promise.resolve(Response.json(rows))));
    assertEquals(result, "unknown");
  }
  const client = testClient((_input, init) => new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("timeout")), { once: true });
  }));
  const result = await __testables.runQueueCheck(client, 25);
  assertEquals(result, "unknown");
  const db = { ok: true, latency_ms: 5 };
  assertEquals(__testables.buildHealthResponse(db, result).ok, true);
  assertEquals(__testables.buildHealthResponse(db, result, true).ok, false);
});
