/**
 * Shared database helpers for DSR request management.
 */

import {
  createAdminSupabaseClient,
  verifyOrgMembership,
} from "../_shared/supabase-clients.ts";
import { optionalSecret } from "../_shared/require-secret.ts";
import { sendResendEmail } from "../_shared/resend-send-email.ts";
import type { DsrRequestRow } from "./dsr-action-types.ts";

export type AdminClient = ReturnType<typeof createAdminSupabaseClient>;

export async function getOrgRole(
  admin: AdminClient,
  userId: string,
  organizationId: string,
): Promise<"owner" | "admin" | "member" | null> {
  const membership = await verifyOrgMembership(admin, userId, organizationId);
  if (!membership.isMember || !membership.role) {
    return null;
  }
  return membership.role as "owner" | "admin" | "member";
}

export async function logEvent(
  admin: AdminClient,
  dsrRequestId: string,
  eventType: string,
  actorId: string,
  actorEmail: string | null | undefined,
  summary: string,
  details: Record<string, unknown> = {},
) {
  const { error } = await admin.from("dsr_request_events").insert({
    dsr_request_id: dsrRequestId,
    event_type: eventType,
    actor_id: actorId,
    actor_email: actorEmail ?? null,
    summary,
    details,
  });

  if (error) {
    console.error("[MANAGE-DSR] Event log failed:", error.message);
  }
}

export async function updateWithConcurrency(
  admin: AdminClient,
  dsrRequestId: string,
  organizationId: string,
  expectedUpdatedAt: string,
  patch: Record<string, unknown>,
): Promise<{ ok: boolean; conflict: boolean; error: string | null }> {
  const nextUpdatedAt = new Date().toISOString();
  const { data, error } = await admin
    .from("dsr_requests")
    .update({
      ...patch,
      updated_at: nextUpdatedAt,
    })
    .eq("id", dsrRequestId)
    .eq("organization_id", organizationId)
    .eq("updated_at", expectedUpdatedAt)
    .select("id")
    .maybeSingle();

  if (error) {
    return { ok: false, conflict: false, error: error.message };
  }

  if (!data) {
    return { ok: false, conflict: true, error: null };
  }

  return { ok: true, conflict: false, error: null };
}

export async function fetchRequest(
  admin: AdminClient,
  dsrRequestId: string,
  organizationId: string,
): Promise<DsrRequestRow | null> {
  const { data, error } = await admin
    .from("dsr_requests")
    .select("*")
    .eq("id", dsrRequestId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  return data as DsrRequestRow;
}

type NoticeAction = "deny" | "extend" | "complete";

export async function dispatchNotice(
  request: DsrRequestRow,
  action: NoticeAction,
  site: string | null,
  apiKey: string | null,
  send = sendResendEmail,
) {
  // Follow the privacy intake mail policy. Never contact requesters from a preview.
  if (site?.replace(/\/+$/, "") !== "https://equipqr.app") return "disabled";
  if (!apiKey || !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(request.requester_email)) return "failed";
  const message = {
    deny: "Your privacy request has been denied.",
    extend: `The deadline for your privacy request has been extended to ${new Date(request.extended_due_at ?? request.due_at).toISOString().slice(0, 10)}.`,
    complete: "Your privacy request has been completed.",
  }[action];
  const result = await send({
    apiKey,
    idempotencyKey: `dsr-${request.id}-${action}-${request.updated_at}`,
    from: "EquipQR <notifications@equipqr.app>",
    to: [request.requester_email],
    subject: "EquipQR privacy request update",
    html: `<p>${message}</p><p>For details, contact privacy@equipqr.app.</p>`,
  });
  return result.data?.id ? "accepted" : "failed";
}

export async function sendLifecycleNotice(
  admin: AdminClient,
  request: DsrRequestRow,
  userId: string,
  userEmail: string | null | undefined,
  action: NoticeAction,
) {
  const outcome = await dispatchNotice(request, action, optionalSecret("PUBLIC_SITE_URL"), optionalSecret("RESEND_API_KEY"));
  const accepted = outcome === "accepted";
  const summary = accepted ? "Email provider accepted the notice"
    : outcome === "disabled" ? "Notice not sent. Email is disabled in this environment." : "Notice failed. Retry from this case.";
  await logEvent(admin, request.id, accepted ? "notice_sent" : "notice_failed",
    userId, userEmail, summary, { action, outcome });
}
