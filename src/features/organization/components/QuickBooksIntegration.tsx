/**
 * QuickBooks Integration Component
 *
 * Compact horizontal-row layout showing connection status and actions.
 */

import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { LoadError } from '@/components/common/LoadError';
import { announceIntegrationChange } from '../hooks/useIntegrationChanges';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Link2,
  Unlink,
  ExternalLink,
  CheckCircle,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  generateQuickBooksAuthUrl,
  isQuickBooksConfigured,
  getConnectionStatus,
  updateQuickBooksConnection,
} from '@/services/quickbooks';
import { useQuickBooksAccess } from '@/hooks/useQuickBooksAccess';
import { toast } from 'sonner';
import { QuickBooksMarkIcon } from '@/components/icons/QuickBooksMarkIcon';
import { IntegrationLoadingCard } from '@/features/organization/components/IntegrationLoadingCard';
import { IntegrationNotConfiguredCard } from '@/features/organization/components/IntegrationNotConfiguredCard';
import {
  IntegrationCardHeader,
  IntegrationCardLayout,
  IntegrationInlineActions,
  integrationActionButtonClassName,
} from '@/features/organization/components/IntegrationCardLayout';

const quickBooksMark = <QuickBooksMarkIcon />;

interface QuickBooksIntegrationProps {
  /** @deprecated - No longer used. Permission is now derived from useQuickBooksAccess hook. */
  currentUserRole?: 'owner' | 'admin' | 'member';
}

export const QuickBooksIntegration = ({
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  currentUserRole: _currentUserRole,
}: QuickBooksIntegrationProps) => {
  const { currentOrganization } = useOrganization();
  const { formatTime } = useFormatTimestamp();
  const queryClient = useQueryClient();
  const [disconnectId, setDisconnectId] = useState<string>();
  const [resetFor, setResetFor] = useState<string>();
  const [isConnecting, setIsConnecting] = useState(false);

  const { data: canManage = false, isLoading: permissionLoading, isError: permissionError, refetch: retryAccess } = useQuickBooksAccess();

  const isConfigured = isQuickBooksConfigured();

  const {
    data: connectionStatus,
    isLoading: statusLoading,
    error: statusError,
    refetch: retryConnection,
  } = useQuery({
    queryKey: ['quickbooks', 'connection', currentOrganization?.id],
    queryFn: () => getConnectionStatus(currentOrganization!.id),
    enabled: !!currentOrganization?.id && canManage && isConfigured,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: 'always',
    refetchInterval: query => query.state.data?.reviewState ? 15_000 : false,
  });

  const handleConnect = async () => {
    if (!currentOrganization?.id) return;

    setIsConnecting(true);
    try {
      const authUrl = await generateQuickBooksAuthUrl({
        organizationId: currentOrganization.id,
        redirectUrl: window.location.pathname,
      });
      window.location.href = authUrl;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to start OAuth flow';
      toast.error(message);
      setIsConnecting(false);
    }
  };

  const change = useMutation({
    mutationFn: (intent: 'confirm' | 'revoke' | 'choose') => {
      const id = connectionStatus?.connectionId;
      if (!id || !currentOrganization?.id) throw new Error('Refresh the connection and try again.');
      return updateQuickBooksConnection(currentOrganization.id, id,
        intent === 'confirm' ? 'confirm' : 'revoke', intent === 'confirm' && resetFor === id);
    },
    onSuccess: (result, intent) => {
      if (result === 'pending') {
        toast.warning('Exports paused. Intuit has not confirmed revocation yet.');
      } else if (result === 'confirmed') {
        toast.success('QuickBooks connected successfully');
      } else if (intent === 'choose') {
        void handleConnect();
      } else {
        toast.success(connectionStatus?.isConnected ? 'QuickBooks disconnected' : 'QuickBooks access revoked');
      }
    },
    onError: (error: Error) => toast.error(error.message),
    onSettled: async () => {
      setResetFor(undefined);
      announceIntegrationChange('quickbooks');
      await queryClient.invalidateQueries({ queryKey: ['quickbooks'] });
    },
  });

  if (permissionError) return <LoadError label="QuickBooks access" retry={retryAccess} />;

  if (!permissionLoading && !canManage) {
    return null;
  }

  if (permissionLoading || statusLoading) {
    return <IntegrationLoadingCard label="Loading QuickBooks..." />;
  }

  if (!isConfigured) {
    return (
      <IntegrationNotConfiguredCard
        title="QuickBooks Online"
        description="Export work orders as unsent invoices"
        icon={quickBooksMark}
      />
    );
  }

  if (statusError) {
    return (
      <IntegrationCardLayout>
        <IntegrationCardHeader
          title="QuickBooks Online"
          description="Export work orders as unsent invoices"
          icon={quickBooksMark}
        />
        <LoadError label="the QuickBooks connection" retry={retryConnection} />
      </IntegrationCardLayout>
    );
  }

  const status = connectionStatus;
  const active = status?.isConnected;
  const expired = active && status?.isRefreshTokenValid === false;
  const review = status?.reviewState === 'review';
  const cleanup = status?.reviewState === 'revoking' || status?.reviewState === 'expired';
  const resetNeeded = status?.switching && !!status.mappingCount;
  const busy = isConnecting || change.isPending;
  const company = status?.companyName || (status?.realmId ? `Company ID ${status.realmId}` : 'QuickBooks');
  const environment = status?.environment === 'sandbox' ? 'Sandbox'
    : status?.environment === 'production' ? 'Production'
    : window.location.hostname === 'preview.equipqr.app' ? 'Sandbox' : undefined;

  return (
    <IntegrationCardLayout>
      <IntegrationCardHeader
        title="QuickBooks Online"
        description={active || review || cleanup
          ? [company, environment].filter(Boolean).join(' · ')
          : 'Export work orders as unsent invoices'}
        icon={quickBooksMark}
        badge={active && !expired ? (
          <Badge variant="outline" className="bg-success/10 text-success border-success/30 text-xs">
            <CheckCircle className="h-3 w-3 mr-1" />Connected
          </Badge>
        ) : (
          <Badge variant="secondary" className="text-xs">
            {review ? 'Review company' : cleanup || expired ? 'Exports paused' : 'Not connected'}
          </Badge>
        )}
        actions={active ? (
          <IntegrationInlineActions>
            <Button variant="outline" size="sm" className={integrationActionButtonClassName}
              onClick={() => setDisconnectId(status.connectionId)} disabled={busy}>
              <Unlink className="h-3.5 w-3.5 mr-1.5" />{expired ? 'Disconnect and reconnect' : 'Disconnect'}
            </Button>
            <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" asChild>
              <a href="https://appcenter.intuit.com/app/connect" target="_blank" rel="noopener noreferrer"
                aria-label="Manage QuickBooks connections (opens in new tab)">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </Button>
          </IntegrationInlineActions>
        ) : review || cleanup ? null : (
          <Button size="sm" className={integrationActionButtonClassName} onClick={handleConnect} disabled={busy}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Link2 className="h-3.5 w-3.5 mr-1.5" />}
            Connect
          </Button>
        )}
      />
      {review && (
        <section className="space-y-3 border-t pt-4 text-sm scroll-mb-24" aria-label="Review QuickBooks company">
          <h3 className="text-base font-semibold tracking-normal break-words">Connect {currentOrganization?.name} to {company}?</h3>
          <p>Work orders will export here as unsent invoices. Exports stay paused until you confirm.</p>
          {status.reviewDeadline && <p className="text-muted-foreground">
            Review by {formatTime(status.reviewDeadline)}.
          </p>}
          {status.canConfirm ? (
            <>
              {resetNeeded && (
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1" checked={resetFor === status.connectionId}
                    onChange={e => setResetFor(e.target.checked ? status.connectionId : undefined)} />
                  <span>Clear {status.mappingCount} existing QuickBooks customer links for this company change.
                    Teams and customer records stay in EquipQR. Review and remap them before exporting.</span>
                </label>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy || (resetNeeded && resetFor !== status.connectionId)}
                  onClick={() => change.mutate('confirm')}>Use this company</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => change.mutate('choose')}>
                  Choose another company
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => change.mutate('revoke')}>Cancel</Button>
              </div>
            </>
          ) : <p>Only the person who started this connection can confirm or cancel it.</p>}
        </section>
      )}
      {cleanup && (
        <div role="status" className="space-y-3 border-t pt-4 text-sm">
          <p>{status.reviewState === 'expired' ? 'Company review expired.' : 'Intuit has not confirmed revocation.'}
            {' '}Exports are paused. EquipQR will retry automatically.</p>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => change.mutate('revoke')}>Retry revocation</Button>
        </div>
      )}
      {expired && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>Authorization expired. Reconnect QuickBooks to continue exporting invoices.</AlertDescription>
        </Alert>
      )}
      {active && (
        <>
          <p className="text-sm text-muted-foreground">{expired ? 'Disconnect and reconnect to choose the company in Intuit.' : 'To change companies, disconnect and choose a company through Intuit.'}</p>
          <AlertDialog open={!!disconnectId && disconnectId === status.connectionId}
            onOpenChange={open => { if (!open) setDisconnectId(undefined); }}>
            <AlertDialogContent className="w-[calc(100%_-_2rem)] max-h-[calc(100dvh_-_2rem)] overflow-y-auto">
              <AlertDialogHeader>
                <AlertDialogTitle>Disconnect {company}?</AlertDialogTitle>
                <AlertDialogDescription>
                  This pauses exports for {currentOrganization?.name} and revokes access at Intuit.
                  Reconnecting to the same company keeps your customer links.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => change.mutate(expired ? 'choose' : 'revoke')}>
                  {expired ? 'Disconnect and reconnect' : 'Disconnect QuickBooks'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </IntegrationCardLayout>
  );
};
