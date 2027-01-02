/**
 * Read-only DSR actions: list_queue and get_case.
 */

import {
  createErrorResponse,
  createJsonResponse,
  verifyOrgAdmin,
} from "../_shared/supabase-clients.ts";
import { fetchRequest, type AdminClient } from "./dsr-db-helpers.ts";
import { buildSlaBucket, type DsrRequestRow, type ReadAction } from "./dsr-action-types.ts";

// PostgREST responses are bounded. Read every page of the authorized query,
// including the oldest cases, and reject partial results on a failed page.
export async function readDsrPages<T extends { id: string }>(query: {
  range(from: number, to: number): PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
    count: number | null;
  }>;
}): Promise<T[] | null> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  do {
    const { data, count, error } = await query.range(rows.length, rows.length + 249);
    if (error || !data || count == null || (total !== undefined && count !== total)) return null;
    if (data.length === 0 && rows.length < count) return null;
    total = count;
    for (const row of data) {
      if (seen.has(row.id)) return null;
      seen.add(row.id);
      rows.push(row);
    }
  } while (rows.length < total);
  return rows;
}

export async function handleReadAction(
  admin: AdminClient,
  userId: string,
  organizationId: string,
  action: ReadAction,
  dsrRequestId?: string,
): Promise<Response> {
  const canAdminOrg = await verifyOrgAdmin(admin, userId, organizationId);
  if (!canAdminOrg) {
    return createErrorResponse("Forbidden", 403);
  }

  if (action === "list_queue") {
    const data = await readDsrPages(admin
      .from("dsr_requests")
      .select("id, organization_id, request_type, status, received_at, requester_email, due_at, extended_due_at", { count: "exact" })
      .eq("organization_id", organizationId)
      .order("received_at", { ascending: false })
      .order("id"));

    if (!data) {
      return createErrorResponse("Failed to fetch queue", 500);
    }

    const requests = (data as DsrRequestRow[]).map((request) => ({
      ...request,
      sla_bucket: buildSlaBucket(request),
    }));

    return createJsonResponse({
      success: true,
      action,
      requests,
    });
  }

  if (!dsrRequestId || typeof dsrRequestId !== "string") {
    return createErrorResponse("Missing required field: dsrRequestId", 400);
  }

  const request = await fetchRequest(admin, dsrRequestId, organizationId);
  if (!request) {
    return createErrorResponse("Not found", 404);
  }

  const events = await readDsrPages(admin
    .from("dsr_request_events")
    .select("*", { count: "exact" })
    .eq("dsr_request_id", dsrRequestId)
    .order("created_at", { ascending: false })
    .order("id"));

  if (!events) {
    return createErrorResponse("Failed to fetch case details", 500);
  }

  return createJsonResponse({
    success: true,
    action,
    request: { ...request, sla_bucket: buildSlaBucket(request) },
    events: events ?? [],
  });
}
