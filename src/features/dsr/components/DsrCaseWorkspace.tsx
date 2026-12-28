import { useMemo } from 'react';
import { toast } from 'sonner';
import type { DsrRequest, DsrRequestEvent } from '@/features/dsr/api/dsrApi';
import { Button } from '@/components/ui/button';
import { checklistComplete, DsrChecklistPanel } from '@/features/dsr/components/DsrChecklistPanel';
import { DsrEvidencePanel } from '@/features/dsr/components/DsrEvidencePanel';
import { DsrLifecycleActions } from '@/features/dsr/components/DsrLifecycleActions';

interface DsrCaseWorkspaceProps {
  request: DsrRequest;
  events: DsrRequestEvent[];
  canManageDsr: boolean;
  pending: boolean;
  onMutate: (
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
    payload?: Record<string, unknown>,
  ) => Promise<void>;
}

export function DsrCaseWorkspace({ request, events, canManageDsr, pending, onMutate }: DsrCaseWorkspaceProps) {
  const timeline = useMemo(
    () => [...events].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [events],
  );

  const closed = request.status === 'completed' || request.status === 'denied';
  const notice = timeline.find(event => ['notice_sent', 'notice_failed'].includes(event.event_type));
  const noticeAction = notice?.details?.action;

  const runMutation = async (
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
    payload?: Record<string, unknown>,
  ) => {
    if (!canManageDsr) {
      toast.error('You do not have permission to manage this privacy request.');
      return;
    }

    try {
      await onMutate(action, payload);
      toast.success(action === 'request_export' || action === 'retry_export'
        ? 'Evidence download started.' : 'Case updated. Review the timeline for details.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Action failed';
      toast.error(message);
    }
  };

  return (
    <div className="min-w-0 space-y-4 wrap-anywhere">
      <div className="rounded-md border p-3">
        <h2 className="text-lg font-semibold">Case Details</h2>
        <p className="text-sm text-muted-foreground mt-1">Requester: {request.requester_email}</p>
        <p className="text-sm text-muted-foreground">Type: {request.request_type}</p>
        <p className="text-sm text-muted-foreground">Status: {request.status}</p>
        {canManageDsr && request.details?.trim() && (
          <div className="mt-3">
            <h3 className="text-sm font-medium">Requester’s instructions</h3>
            <p className="mt-1 whitespace-pre-wrap text-sm">{request.details}</p>
          </div>
        )}
      </div>

      {notice?.event_type === 'notice_failed' && (
        <div role="alert" className="space-y-2 rounded-md border p-3 text-sm">
          <p>{notice.summary}</p>
          {canManageDsr && notice.details?.outcome !== 'disabled' && typeof noticeAction === 'string' && (
            <Button disabled={pending} onClick={() => runMutation('resend_notice', { details: { action: noticeAction } })}>
              Retry notice
            </Button>
          )}
        </div>
      )}

      {!closed && <DsrLifecycleActions
        canManageDsr={canManageDsr}
        canVerify={request.status === 'received' || request.status === 'verifying'}
        isProcessing={request.status === 'processing' && checklistComplete(request)}
        pending={pending}
        extended={!!request.extended_due_at}
        onVerify={(verificationMethod) => runMutation('verify', { verificationMethod })}
        onComplete={() => runMutation('complete')}
        onDeny={(reason) => runMutation('deny', { reason })}
        onExtend={(reason) => runMutation('extend', { reason })}
      />}

      <DsrChecklistPanel request={request} pending={pending || !canManageDsr}
        onRecord={(step, summary) => runMutation('record_fulfillment_step', { summary, details: { step } })} />

      <DsrEvidencePanel
        canManageDsr={canManageDsr}
        exportArtifacts={request.export_artifacts}
        onGenerate={() => runMutation('request_export')}
        onRetry={() => runMutation('retry_export')}
        disabled={pending}
      />

      <div className="rounded-md border p-3">
        <h3 className="text-sm font-medium mb-2">Timeline</h3>
        <div className="space-y-2">
          {timeline.length === 0 ? <p className="text-sm text-muted-foreground">No events yet.</p> : null}
          {timeline.map((event) => (
            <div key={event.id} className="rounded-sm border p-2">
              <p className="text-sm font-medium">{event.summary}</p>
              <p className="text-xs text-muted-foreground">
                {event.event_type.replaceAll('_', ' ')} • {new Date(event.created_at).toLocaleString()}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
