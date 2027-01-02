import React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  CheckCircle2,
  ClipboardList,
  Camera,
  Package,
  MessageSquare,
  Play,
  Ban,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { WorkOrderStatus } from '@/features/work-orders/types/workOrder';
import { isTerminalStatus } from '../utils/workOrderHelpers';
import { getPMActionLabel } from '../utils/pmChecklistStats';
import { START_WORK_ASSIGNEE_REQUIRED_COPY } from '@/features/work-orders/utils/startWorkActionCopy';
export interface MobileWorkOrderFieldNextActionProps {
  workOrder: {
    id: string;
    status: WorkOrderStatus;
    assignee_id?: string | null;
    has_pm?: boolean;
    updated_at?: string | null;
  };
  pm: {
    status?: string | null;
    progress: number;
    total: number;
  };
  permissions: {
    canAddNotes: boolean;
    canUpload: boolean;
    canWork: boolean;
  };
  sync: {
    isOnline: boolean;
    isSyncing: boolean;
    pendingCount: number;
    failedCount: number;
  };
  onAcceptWorkOrder: () => void;
  onStartWork: () => void;
  onResumeWork: () => void;
  onContinueChecklist: () => void;
  onAddNote: () => void;
  onAddPhoto: () => void;
  onParts?: () => void;
  onComplete: () => void;
  onRetrySync?: () => void;
  isActionPending?: boolean;
  hideCaptureActions?: boolean;
}

function syncBannerCopy(sync: MobileWorkOrderFieldNextActionProps['sync']): {
  tone: 'neutral' | 'warning' | 'destructive' | 'info';
  message: string;
} | null {
  if (sync.failedCount > 0) {
    return { tone: 'destructive', message: 'Sync failed - tap Retry to try again.' };
  }
  if (sync.isSyncing) {
    return { tone: 'info', message: 'Syncing...' };
  }
  if (sync.pendingCount > 0) {
    return { tone: 'warning', message: sync.isOnline ? 'Sync pending' : 'Saved offline - will sync when you reconnect.' };
  }
  if (!sync.isOnline) {
    return { tone: 'warning', message: 'Offline. Notes, photos and status changes sync when you reconnect.' };
  }
  return null;
}

export const MobileWorkOrderFieldNextAction: React.FC<MobileWorkOrderFieldNextActionProps> = ({
  workOrder,
  pm,
  permissions,
  sync,
  onAcceptWorkOrder,
  onStartWork,
  onResumeWork,
  onContinueChecklist,
  onAddNote,
  onAddPhoto,
  onParts,
  onComplete,
  onRetrySync,
  isActionPending = false,
  hideCaptureActions = false,
}) => {
  const syncBanner = syncBannerCopy(sync);
  const pmIncomplete =
    !!workOrder.has_pm && pm.status !== 'completed';
  const pmAction = getPMActionLabel(pm);
  const canCapture = !hideCaptureActions && (permissions.canAddNotes || permissions.canUpload || !!onParts);
  const hasActions = !isTerminalStatus(workOrder.status) && (permissions.canWork || canCapture);
  if (!syncBanner && !hasActions) return null;
  const canStartWork = Boolean(workOrder.assignee_id);

  const noteAndPhotoRow = hideCaptureActions ? null : (
    <div className="flex flex-wrap gap-2">
      {permissions.canAddNotes ? (
        <Button type="button" variant="outline" className="min-h-11 flex-1 gap-1 px-2 max-[360px]:px-1 max-[360px]:[&_svg]:hidden" onClick={onAddNote}>
          <MessageSquare className="h-4 w-4 shrink-0" aria-hidden />
          Add note
        </Button>
      ) : null}
      {permissions.canUpload ? (
        <Button type="button" variant="outline" className="min-h-11 flex-1 gap-1 px-2 max-[360px]:px-1 max-[360px]:[&_svg]:hidden" onClick={onAddPhoto}>
          <Camera className="h-4 w-4 shrink-0" aria-hidden />
          Photo
        </Button>
      ) : null}
      {onParts && (
        <Button type="button" variant="outline" className="min-h-11 flex-1 gap-1 px-2 max-[360px]:px-1 max-[360px]:[&_svg]:hidden" onClick={onParts}>
          <Package className="size-4 shrink-0" aria-hidden />
          Parts
        </Button>
      )}
    </div>
  );

  const noteOnlyRow =
    !hideCaptureActions && permissions.canAddNotes ? (
      <Button type="button" variant="outline" className="min-h-11 w-full" onClick={onAddNote}>
        <MessageSquare className="h-4 w-4 shrink-0" aria-hidden />
        Add note
      </Button>
    ) : null;

  return (
    <Card className="border-primary/25 lg:hidden" aria-label={hasActions ? 'Next field actions' : 'Sync status'}>
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold">{hasActions ? 'Next step' : 'Sync status'}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div aria-live="polite" className="empty:hidden text-sm text-muted-foreground">
          {syncBanner ? (
            <div
              className={cn(
                'flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5',
                syncBanner.tone === 'destructive' && 'bg-destructive/10 text-destructive',
                syncBanner.tone === 'warning' && 'bg-warning/15 text-warning',
                syncBanner.tone === 'info' && 'bg-info/15 text-info',
              )}
            >
              {sync.failedCount > 0 ? <Ban className="h-4 w-4 shrink-0" aria-hidden /> : null}
              {!sync.isOnline && sync.failedCount === 0 ? <WifiOff className="h-4 w-4 shrink-0" aria-hidden /> : null}
              <span>{syncBanner.message}</span>
              {sync.failedCount > 0 && onRetrySync ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="ml-auto min-h-11"
                  onClick={onRetrySync}
                >
                  <RefreshCw className="mr-1 h-4 w-4" aria-hidden />
                  Retry sync
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        {workOrder.status === 'submitted' && permissions.canWork ? (
          <>
            <Button type="button" className="h-12 min-h-11 w-full text-base font-semibold" onClick={onAcceptWorkOrder} disabled={isActionPending}>
              Accept work order
            </Button>
            {noteOnlyRow}
          </>
        ) : null}

        {(workOrder.status === 'accepted' || workOrder.status === 'assigned') && permissions.canWork ? (
          <>
            <Button
              type="button"
              className="h-12 min-h-11 w-full text-base font-semibold"
              onClick={onStartWork}
              disabled={!canStartWork || isActionPending}
            >
              <Play className="mr-2 h-5 w-5" aria-hidden />
              Start work
            </Button>
            {!canStartWork ? (
              <p className="text-sm text-muted-foreground">{START_WORK_ASSIGNEE_REQUIRED_COPY}</p>
            ) : null}
            {noteAndPhotoRow}
          </>
        ) : null}

        {workOrder.status === 'in_progress' && permissions.canWork ? (
          <>
            {pmIncomplete ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Checklist:{' '}
                  <span className="font-medium text-foreground">
                    {pm.progress} of {pm.total} items
                  </span>
                </p>
                {pm.total > 0 && (
                  <progress
                    className="block h-1.5 w-full accent-primary"
                    value={pm.progress}
                    max={pm.total}
                    aria-label="PM checklist progress"
                  />
                )}
                {pm.total > 0 && pm.progress >= pm.total && (
                  <p className="text-sm text-muted-foreground">Review the results and finish this PM before closing the order.</p>
                )}
                <Button
                  type="button"
                  className="h-12 min-h-11 w-full text-base font-semibold"
                  onClick={onContinueChecklist}
                >
                  <ClipboardList className="mr-2 h-5 w-5" aria-hidden />
                  {pmAction}
                </Button>
              </>
            ) : (
              <Button type="button" className="h-12 min-h-11 w-full text-base font-semibold" onClick={onComplete} disabled={isActionPending}>
                <CheckCircle2 className="mr-2 h-5 w-5" aria-hidden />
                Complete work order
              </Button>
            )}
            {noteAndPhotoRow}
          </>
        ) : null}

        {workOrder.status === 'on_hold' && permissions.canWork ? (
          <>
            <Button type="button" className="h-12 min-h-11 w-full text-base font-semibold" onClick={onResumeWork} disabled={isActionPending}>
              <Play className="mr-2 h-5 w-5" aria-hidden />
              Resume work
            </Button>
            {noteAndPhotoRow}
          </>
        ) : null}

        {hasActions && !permissions.canWork && canCapture ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-muted-foreground">Add details here. The shop updates the job status.</p>
            {noteAndPhotoRow}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
};

