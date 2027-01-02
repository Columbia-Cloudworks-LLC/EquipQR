import { assertEquals } from "jsr:@std/assert@1";
import { buildEvidence } from "./dsr-export-artifacts.ts";
import { dispatchNotice } from "./dsr-db-helpers.ts";
import type { DsrRequestRow } from "./dsr-action-types.ts";

const sample: DsrRequestRow = {
  id: "sample", status: "processing", request_type: "access", organization_id: "org",
  received_at: "2026-03-02T09:00:00Z", updated_at: "2026-03-03T09:00:00Z", due_at: "2026-04-01T09:00:00Z",
  requester_email: "case@example.test", verification_method: "manual_review", checklist_progress: {},
  required_checklist_steps: ["verify_identity"], export_artifacts: null,
};

Deno.test("evidence hashes the downloaded bytes and excludes the requester address", async () => {
  const events = [{ summary: "Review complete" }];
  const result = await buildEvidence(sample, events, sample.updated_at);
  assertEquals(JSON.parse(result.content).events, events);
  assertEquals(result.content.includes(sample.requester_email), false);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(result.content)));
  assertEquals(result.checksum.length, 64);
  assertEquals(Uint8Array.from(result.checksum.match(/../g) ?? [], part => parseInt(part, 16)), digest);
});

Deno.test("preview cannot send notices and acceptance requires a real provider response", async () => {
  let attempts = 0;
  const send = async () => {
    attempts++;
    return { data: { id: "accepted-id" }, error: null };
  };
  const site = "https://equipqr.app";
  assertEquals(await dispatchNotice(sample, "complete", "https://preview.equipqr.app", "test", send), "disabled");
  assertEquals(await dispatchNotice(sample, "complete", site, null, send), "failed");
  assertEquals(attempts, 0);
  assertEquals(await dispatchNotice(sample, "complete", site, "test", send), "accepted");
  assertEquals(attempts, 1);
  assertEquals(await dispatchNotice(sample, "deny", site, "test", async () => ({
    data: null, error: { name: "error", message: "failed" },
  })), "failed");
});
