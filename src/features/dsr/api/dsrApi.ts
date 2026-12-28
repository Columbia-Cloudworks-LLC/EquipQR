import { downloadBlob } from '@/utils/exportUtils';
import { supabase } from '@/integrations/supabase/client';

export type DsrStatus = 'received' | 'verifying' | 'processing' | 'completed' | 'denied';
export type DsrSlaBucket = 'overdue' | 'due_soon' | 'on_track' | 'closed';

export interface DsrRequest {
  id: string;
  status: DsrStatus;
  request_type: string;
  requester_email: string;
  requester_name: string;
  details?: string | null;
  organization_id: string | null;
  due_at: string;
  extended_due_at: string | null;
  received_at: string;
  updated_at: string;
  checklist_progress: Record<string, unknown> | null;
  required_checklist_steps: string[] | null;
  export_artifacts: Record<string, unknown> | null;
  sla_bucket?: DsrSlaBucket;
}

export type DsrQueueItem = Pick<DsrRequest,
  'id' | 'status' | 'organization_id' | 'request_type' | 'requester_email' | 'due_at' | 'extended_due_at' | 'sla_bucket'
>;

export interface DsrRequestEvent {
  id: string;
  dsr_request_id: string;
  event_type: string;
  actor_id: string | null;
  actor_email: string | null;
  summary: string;
  details: Record<string, unknown>;
  created_at: string;
}

interface FunctionErrorPayload {
  error?: string;
}

async function invokeManageDsr(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke('manage-dsr-request', { body });

  if (error) {
    // Only the case endpoint's explicit missing-record response is final.
    // A gateway 404 or a failed mutation still needs the normal error path.
    if (body.action === 'get_case' && error.context instanceof Response && error.context.status === 404) {
      const payload: FunctionErrorPayload | null = await error.context.json().catch(() => null);
      if (payload?.error === 'Not found') return { request: null, events: [] };
    }
    throw new Error(error.message || 'Failed to invoke manage-dsr-request');
  }

  if (data && typeof data === 'object' && 'error' in data) {
    const payload = data as FunctionErrorPayload;
    throw new Error(payload.error || 'DSR function returned an error');
  }

  return data as Record<string, unknown>;
}

export async function fetchDsrQueue(organizationId: string): Promise<DsrQueueItem[]> {
  const data = await invokeManageDsr({
    action: 'list_queue',
    organizationId,
  });

  return (data.requests ?? []) as DsrQueueItem[];
}

export async function fetchDsrCase(organizationId: string, dsrRequestId: string): Promise<{ request: DsrRequest | null; events: DsrRequestEvent[] }> {
  const data = await invokeManageDsr({
    action: 'get_case',
    organizationId,
    dsrRequestId,
  });

  return {
    request: (data.request ?? null) as DsrRequest | null,
    events: (data.events ?? []) as DsrRequestEvent[],
  };
}

export async function mutateDsrRequest(
  organizationId: string,
  dsrRequestId: string,
  action:
    | 'verify'
    | 'deny'
    | 'extend'
    | 'record_fulfillment_step'
    | 'fulfill_deletion'
    | 'complete'
    | 'add_note'
    | 'request_export'
    | 'retry_export'
    | 'resend_notice',
  expectedUpdatedAt: string,
  payload: Record<string, unknown> = {},
): Promise<DsrRequest> {
  const data = await invokeManageDsr({
    ...payload,
    organizationId,
    dsrRequestId,
    action,
    expected_updated_at: expectedUpdatedAt,
  });

  if (action === 'request_export' || action === 'retry_export') {
    const artifact = data.artifact;
    if (!artifact || typeof artifact !== 'object' || !('content' in artifact) ||
      typeof artifact.content !== 'string' || !('checksum' in artifact)) {
      throw new Error('No evidence was returned. Generate the export again.');
    }
    const bytes = new TextEncoder().encode(artifact.content);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const checksum = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    if (checksum !== artifact.checksum) throw new Error('Evidence verification failed. Generate the export again.');
    downloadBlob(new Blob([bytes], { type: 'application/json' }), `case-${dsrRequestId}.json`);
  }
  return data.request as DsrRequest;
}
