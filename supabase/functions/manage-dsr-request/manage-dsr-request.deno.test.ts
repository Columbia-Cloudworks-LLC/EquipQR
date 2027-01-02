import { readDsrPages } from "./dsr-read-actions.ts";
import { assertEquals } from "jsr:@std/assert@1";
import { __testables, handleManageDsrRequest } from "./index.ts";

Deno.test("privacy responses keep the same approved origin as the preflight", async () => {
  for (const origin of ["https://preview.equipqr.app", "https://equipqr.app"]) {
    const request = (method: string) => new Request("http://localhost/manage-dsr-request", {
      method,
      headers: { Origin: origin },
    });
    const preflight = await handleManageDsrRequest(request("OPTIONS"));
    // Use a method error to exercise the real response path without credentials.
    const response = await handleManageDsrRequest(request("GET"));
    assertEquals(preflight.status, 200);
    assertEquals(response.status, 405);
    assertEquals(preflight.headers.get("Access-Control-Allow-Origin"), origin);
    assertEquals(response.headers.get("Access-Control-Allow-Origin"), origin);
    assertEquals(response.headers.get("Vary"), "Origin");
    assertEquals(response.headers.has("X-Correlation-Id"), true);
  }
});

Deno.test("privacy responses do not reflect an untrusted origin", async () => {
  for (const method of ["OPTIONS", "GET"]) {
    const response = await handleManageDsrRequest(new Request("http://localhost/manage-dsr-request", {
      method,
      headers: { Origin: "https://unrelated.invalid" },
    }));
    assertEquals(response.headers.get("Access-Control-Allow-Origin"), "https://equipqr.app");
  }
});

Deno.test("isMutatingAction flags read-only actions correctly", () => {
  assertEquals(__testables.isMutatingAction("list_queue"), false);
  assertEquals(__testables.isMutatingAction("get_case"), false);
  assertEquals(__testables.isMutatingAction("verify"), true);
});

Deno.test("isValidAction rejects removed start_processing action", () => {
  assertEquals(__testables.isValidAction("verify"), true);
  assertEquals(__testables.isValidAction("start_processing"), false);
});

Deno.test("buildSlaBucket marks overdue requests", () => {
  const request = {
    id: "x",
    status: "processing",
    request_type: "access",
    due_at: "2000-01-01T00:00:00.000Z",
    received_at: "1999-01-01T00:00:00.000Z",
    updated_at: "2000-01-01T00:00:00.000Z",
    organization_id: "org-1",
    requester_email: "test@example.com",
    verification_method: null,
    checklist_progress: {},
    required_checklist_steps: [],
    export_artifacts: {},
  };
  assertEquals(__testables.buildSlaBucket(request), "overdue");
  assertEquals(__testables.buildSlaBucket({ ...request, status: "completed" }), "closed");
  assertEquals(__testables.buildSlaBucket({ ...request, status: "denied" }), "closed");
});

Deno.test("privacy queries include the oldest entry and reject failed later pages", async () => {
  const rows = Array.from({ length: 251 }, (_, id) => ({ id: String(id) }));
  const result = await readDsrPages({
    range: async (from, to) => ({ data: rows.slice(from, to + 1), error: null, count: rows.length }),
  });
  assertEquals(result, rows);
  const failed = await readDsrPages({
    range: async from => from === 0
      ? { data: rows.slice(0, 250), error: null, count: rows.length }
      : { data: null, error: { message: "offline" }, count: null },
  });
  assertEquals(failed, null);
});

Deno.test("areRequiredChecklistStepsComplete enforces completion", () => {
  const complete = __testables.areRequiredChecklistStepsComplete({
    id: "x",
    status: "processing",
    request_type: "access",
    due_at: "2099-01-01T00:00:00.000Z",
    received_at: "2099-01-01T00:00:00.000Z",
    updated_at: "2099-01-01T00:00:00.000Z",
    organization_id: "org-1",
    requester_email: "test@example.com",
    verification_method: null,
    checklist_progress: {
      verify_identity: { completed_at: "2099-01-01T01:00:00.000Z" },
      search_systems: { completed_at: "2099-01-01T01:00:00.000Z" },
      fulfill_request: { completed_at: "2099-01-01T01:00:00.000Z" },
    },
    required_checklist_steps: ["verify_identity", "search_systems", "fulfill_request"],
    export_artifacts: {},
  });

  const incomplete = __testables.areRequiredChecklistStepsComplete({
    id: "x",
    status: "processing",
    request_type: "access",
    due_at: "2099-01-01T00:00:00.000Z",
    received_at: "2099-01-01T00:00:00.000Z",
    updated_at: "2099-01-01T00:00:00.000Z",
    organization_id: "org-1",
    requester_email: "test@example.com",
    verification_method: null,
    checklist_progress: {
      verify_identity: { completed_at: "2099-01-01T01:00:00.000Z" },
      search_systems: { completed_at: "2099-01-01T01:00:00.000Z" },
    },
    required_checklist_steps: ["verify_identity", "search_systems", "fulfill_request"],
    export_artifacts: {},
  });

  assertEquals(complete, true);
  assertEquals(incomplete, false);
});
