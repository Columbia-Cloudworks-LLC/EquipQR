/**
 * Pending Sync Banner
 *
 * A persistent alert banner shown at the top of the dashboard when there
 * are offline-queued items pending sync, or when the device is offline.
 *
 * States:
 * - Offline with items  → amber warning with item count
 * - Offline (no items)  → subtle offline indicator
 * - Online with pending → green call-to-action with "Sync Now"
 * - Syncing             → spinner with progress message
 * - Failed items        → red alert with "Retry" option
 *
 * @see https://github.com/Columbia-Cloudworks-LLC/EquipQR/issues/536
 */

import React from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { formatStatusLabel } from '@/features/work-orders/utils/workOrderTimelineLabels';
import { reviewableStatus } from '@/services/offlineQueueService';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { WifiOff, Wifi, RefreshCw, AlertTriangle, CheckCircle, Loader2 } from 'lucide-react';
import { useOfflineQueue } from '@/contexts/OfflineQueueContext';
import { OfflineCopyStatus } from '@/features/offline-queue/components/OfflineCopyStatus';

export const PendingSyncBanner: React.FC = () => {
  const {
    queuedItems,
    queueServiceInstance,
    pendingCount,
    failedCount,
    isOnline,
    isSyncing,
    syncNow,
    retryFailed,
  } = useOfflineQueue();

  const totalActionable = pendingCount + failedCount;

  // Nothing to show — fully synced and online
  if (isOnline && totalActionable === 0 && !isSyncing) {
    return null;
  }

  // ── Syncing state ──────────────────────────────────────────────────────
  if (isSyncing) {
    return (
      <BannerWrapper variant="info">
        <Loader2 className="h-4 w-4 animate-spin shrink-0" />
        <div className="flex-1 min-w-0">
          <AlertTitle className="text-sm font-medium">Syncing</AlertTitle>
          <AlertDescription className="text-xs">
            Syncing {pendingCount} offline item{pendingCount !== 1 ? 's' : ''}...
          </AlertDescription>
        </div>
      </BannerWrapper>
    );
  }

  // ── Offline with queued items ──────────────────────────────────────────
  if (!isOnline && totalActionable > 0) {
    return (
      <BannerWrapper variant="warning">
        <WifiOff className="h-4 w-4 shrink-0" />
        <div className="flex-1 min-w-0">
          <AlertTitle className="text-sm font-medium">You are offline</AlertTitle>
          <AlertDescription className="text-xs">
            {totalActionable} item{totalActionable !== 1 ? 's' : ''} saved locally.
            {failedCount ? ' Check failed items when you reconnect.' : ' They will sync automatically when your connection returns.'}
            <OfflineCopyStatus />
          </AlertDescription>
        </div>
      </BannerWrapper>
    );
  }

  // ── Offline (no items) ─────────────────────────────────────────────────
  if (!isOnline) {
    return (
      <BannerWrapper variant="muted">
        <WifiOff className="h-4 w-4 shrink-0" />
        <div className="flex-1 min-w-0">
          <AlertDescription className="text-xs">
            You are currently offline. Changes will be saved locally.
            <OfflineCopyStatus />
          </AlertDescription>
        </div>
      </BannerWrapper>
    );
  }

  // ── Failed items ───────────────────────────────────────────────────────
  if (failedCount > 0) {
    const change = reviewableStatus(queuedItems);
    return (
      <BannerWrapper variant="destructive">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <div className="flex-1 min-w-0">
          <AlertTitle className="text-sm font-medium">Sync issue</AlertTitle>
          <AlertDescription className="text-xs">
            {failedCount} item{failedCount !== 1 ? 's' : ''} failed to sync. Your changes are still on this device.
            {pendingCount > 0 && ` ${pendingCount} more pending.`}
          </AlertDescription>
          {change && queueServiceInstance && (
            <AlertDialog key={change.id}>
              <AlertDialogTrigger className="py-1 text-xs font-medium underline">Review change</AlertDialogTrigger>
              <AlertDialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-lg">
                <AlertDialogHeader>
                  <AlertDialogTitle>Review WO-{change.payload.workOrderId.slice(0, 8).toUpperCase()}</AlertDialogTitle>
                  <AlertDialogDescription>
                    This device could not sync the change to {formatStatusLabel(change.payload.newStatus)}.
                    {change.payload.assigneeId !== undefined && ' This change includes the assignment.'}
                    {' '}Discarding it keeps the server record and your other offline changes intact.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep change</AlertDialogCancel>
                  <AlertDialogAction className={buttonVariants({ variant: 'destructive' })}
                    onClick={() => queueServiceInstance.discardFailedStatus(change.id)}>
                    Discard status change
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
        <Button variant="outline" size="sm" className="h-7 shrink-0 text-xs" onClick={() => retryFailed()}>
          <RefreshCw className="h-3 w-3 mr-1" />
          Retry
        </Button>
      </BannerWrapper>
    );
  }

  // ── Online with pending items ──────────────────────────────────────────
  if (pendingCount > 0) {
    return (
      <BannerWrapper variant="success">
        <Wifi className="h-4 w-4 shrink-0" />
        <div className="flex-1 min-w-0">
          <AlertTitle className="text-sm font-medium">Back online</AlertTitle>
          <AlertDescription className="text-xs">
            {pendingCount} item{pendingCount !== 1 ? 's' : ''} pending sync.
          </AlertDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs shrink-0"
          onClick={() => syncNow()}
        >
          <CheckCircle className="h-3 w-3 mr-1" />
          Sync Now
        </Button>
      </BannerWrapper>
    );
  }

  return null;
};

// ─── Styled wrapper ──────────────────────────────────────────────────────────

type BannerVariant = 'info' | 'warning' | 'muted' | 'destructive' | 'success';

const variantStyles: Record<BannerVariant, string> = {
  info: 'border-info/30 bg-info/10 text-info dark:border-info/40 dark:bg-info/20 dark:text-info',
  warning: 'border-warning/30 bg-warning/10 text-warning dark:border-warning/50 dark:bg-warning/20 dark:text-warning',
  muted: 'border-muted bg-muted/50 text-muted-foreground',
  destructive: 'border-destructive/50 bg-destructive/10 text-destructive dark:border-destructive/30 dark:bg-destructive/20',
  success: 'border-success/30 bg-success/10 text-success dark:border-success/40 dark:bg-success/20 dark:text-success',
};

const BannerWrapper: React.FC<{
  variant: BannerVariant;
  children: React.ReactNode;
}> = ({ variant, children }) => (
  <Alert
    className={`mx-2 mt-2 mb-0 w-auto flex items-center gap-3 py-2.5 px-4 ${variantStyles[variant]}`}
    role="status"
    aria-live="polite"
  >
    {children}
  </Alert>
);

