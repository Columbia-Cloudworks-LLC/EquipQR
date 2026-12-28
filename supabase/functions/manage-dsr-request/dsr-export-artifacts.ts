import { createErrorResponse, createJsonResponse } from "../_shared/supabase-clients.ts";
import type { DsrRequestRow } from "./dsr-action-types.ts";
import type { AdminClient } from "./dsr-db-helpers.ts";
import { fetchRequest, logEvent, updateWithConcurrency } from "./dsr-db-helpers.ts";

export async function buildEvidence(dsr: DsrRequestRow, events: unknown[], generatedAt: string) {
  // Allowlist case fields. Exclude private intake text and earlier export metadata.
  const content = JSON.stringify({
    generated_at: generatedAt,
    request: {
      id: dsr.id, organization_id: dsr.organization_id, status: dsr.status,
      request_type: dsr.request_type, received_at: dsr.received_at,
      due_at: dsr.extended_due_at ?? dsr.due_at, updated_at: dsr.updated_at,
      verification_method: dsr.verification_method,
      required_checklist_steps: dsr.required_checklist_steps, checklist_progress: dsr.checklist_progress,
    },
    events,
  }, null, 2);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  const checksum = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return { content, checksum };
}

export async function handleEvidenceExport(
  admin: AdminClient,
  dsr: DsrRequestRow,
  dsrRequestId: string,
  organizationId: string,
  expectedUpdatedAt: string,
  userId: string,
  userEmail: string | null | undefined,
  retry: boolean,
): Promise<Response> {
  const previous = dsr.export_artifacts ?? {};
  const attempts = retry ? Number(previous.retry_count ?? 0) + 1 : 0;
  if (retry && (previous.status !== "failed" || attempts > 3)) {
    return createErrorResponse("Start a new evidence export", 400);
  }
  const version = Number(previous.version ?? 0) + (retry ? 0 : 1);
  const now = new Date().toISOString();
  let artifact: Awaited<ReturnType<typeof buildEvidence>> | undefined;
  try {
    // fetchRequest has already checked that this case belongs to the authorized organization.
    const events: unknown[] = [];
    for (;;) {
      const { data, error } = await admin.from("dsr_request_events")
        .select("id, created_at, event_type, actor_id, summary")
        .eq("dsr_request_id", dsrRequestId)
        .order("created_at").order("id").range(events.length, events.length + 499);
      if (error) throw error;
      if (!data?.length) break;
      events.push(...data);
      if (data.length < 500) break;
    }
    artifact = await buildEvidence(dsr, events, now);
  } catch {
    // Retain a retryable failure without writing the request or provider errors into logs.
    artifact = undefined;
  }
  const metadata = {
    version, requested_by: userId, requested_at: now, retry_count: attempts,
    generated_at: artifact ? now : null, checksum_sha256: artifact?.checksum ?? null,
    status: artifact ? "ready" : "failed", last_error: artifact ? null : "Could not prepare evidence",
  };
  const result = await updateWithConcurrency(admin, dsrRequestId, organizationId, expectedUpdatedAt, {
    export_artifacts: metadata,
  });
  if (result.conflict) return createErrorResponse("Conflict", 409);
  if (!result.ok) return createErrorResponse("Could not save export status", 500);

  await logEvent(admin, dsrRequestId, "export_requested", userId, userEmail,
    `Evidence requested (v${version})`, { version });
  await logEvent(admin, dsrRequestId, artifact ? "export_ready" : "export_failed", userId, userEmail,
    `Evidence ${artifact ? "generated" : "failed"} (v${version})`, { version, checksum_sha256: metadata.checksum_sha256 });
  if (!artifact) return createErrorResponse("Could not prepare evidence. Retry the export.", 500);
  const response = createJsonResponse({
    success: true, request: await fetchRequest(admin, dsrRequestId, organizationId), artifact,
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
