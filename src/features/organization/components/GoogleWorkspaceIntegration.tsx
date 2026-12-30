import { LoadError } from '@/components/common/LoadError';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Link2, RefreshCw, Users, Loader2, Unlink, ShieldAlert } from 'lucide-react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useAppToast } from '@/hooks/useAppToast';
import {
  getGoogleWorkspaceConnectionStatus,
  syncGoogleWorkspaceUsers,
} from '@/services/google-workspace';
import { describeGoogleWorkspaceSyncRevocations } from '@/features/organization/utils/googleWorkspaceSyncSummary';
import {
  canSyncGoogleWorkspaceDirectory,
  evaluateGoogleWorkspaceConnectionHealth,
  isGoogleWorkspaceConfigured,
} from '@/services/google-workspace/auth';
import { googleWorkspace } from '@/lib/queryKeys';
import { ORGANIZATION_INTEGRATIONS_PATH, ORGANIZATION_MEMBERS_PATH } from '@/features/organization/constants/routes';
import { GoogleWorkspaceMarkIcon } from '@/components/icons/GoogleWorkspaceMarkIcon';
import { IntegrationLoadingCard } from '@/features/organization/components/IntegrationLoadingCard';
import { IntegrationNotConfiguredCard } from '@/features/organization/components/IntegrationNotConfiguredCard';
import {
  IntegrationCardHeader,
  IntegrationCardLayout,
  integrationActionButtonClassName,
} from '@/features/organization/components/IntegrationCardLayout';
import { GoogleWorkspaceDisconnectDialog } from '@/features/organization/components/GoogleWorkspaceDisconnectDialog';
import { useGoogleWorkspaceConnect } from '@/features/organization/hooks/useGoogleWorkspaceConnect';
import { useGoogleWorkspaceDisconnect } from '@/features/organization/hooks/useGoogleWorkspaceDisconnect';
import { canManageGoogleWorkspaceIntegration } from '@/features/organization/utils/googleWorkspaceManageAccess';

import { useLocation } from 'react-router-dom';
import { permissionLabel, WorkspacePermissions } from './WorkspacePermissions';

const googleWorkspaceMark = <GoogleWorkspaceMarkIcon />;

interface GoogleWorkspaceIntegrationProps {
  currentUserRole: 'owner' | 'admin' | 'member';
}

export const GoogleWorkspaceIntegration = ({ currentUserRole }: GoogleWorkspaceIntegrationProps) => {
  const { currentOrganization } = useOrganization();
  const queryClient = useQueryClient();
  const { toast } = useAppToast();
  const { formatTime } = useFormatTimestamp();
  const [syncSummary, setSyncSummary] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [disconnectDialogOpen, setDisconnectDialogOpen] = useState(false);

  const canManage = canManageGoogleWorkspaceIntegration(currentUserRole);
  const isConfigured = isGoogleWorkspaceConfigured();
  const organizationId = currentOrganization?.id;
  const previous = useLocation().state?.workspaceReconnect;
  const reconnect = !!organizationId && previous?.organizationId === organizationId;

  const { connect: connectDirectory, isConnecting: isConnectingDirectory } = useGoogleWorkspaceConnect({
    organizationId,
    redirectUrl: ORGANIZATION_INTEGRATIONS_PATH,
    consentMode: 'directory',
  });

  const { connect: connectExport, isConnecting: isConnectingExport } = useGoogleWorkspaceConnect({
    organizationId,
    redirectUrl: ORGANIZATION_INTEGRATIONS_PATH,
    consentMode: 'export',
  });

  const isConnecting = isConnectingDirectory || isConnectingExport;

  const disconnectMutation = useGoogleWorkspaceDisconnect(organizationId);

  const { data: connectionStatus, isLoading, isError, refetch } = useQuery({
    queryKey: googleWorkspace.connection(organizationId ?? ''),
    queryFn: () => getGoogleWorkspaceConnectionStatus(organizationId!),
    enabled: !!organizationId && canManage,
    refetchOnWindowFocus: 'always',
    staleTime: 60 * 1000,
  });

  const connectionHealth = evaluateGoogleWorkspaceConnectionHealth(connectionStatus);
  const canSyncDirectory = canSyncGoogleWorkspaceDirectory(connectionStatus);

  const handleSync = async () => {
    if (!organizationId) return;
    setSyncSummary('');
    setIsSyncing(true);
    try {
      const result = await syncGoogleWorkspaceUsers(organizationId);
      const revocationSummary = describeGoogleWorkspaceSyncRevocations(result);
      setSyncSummary(result.usersSynced + ' users loaded at ' + formatTime(new Date()) + '.' + revocationSummary);
      toast({
        title: 'Directory synced',
        description: `${result.usersSynced} users loaded.${revocationSummary}`,
      });
      await queryClient.invalidateQueries({ queryKey: googleWorkspace.root });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Please try again.';
      const isTokenError = /revoked|expired|token|not connected|401|403/i.test(message);
      toast({
        title: 'Failed to sync users',
        description: isTokenError
          ? 'Google Workspace authorization is no longer valid. Disconnect and connect again from this page.'
          : message,
        variant: 'error',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleConfirmDisconnect = () => {
    disconnectMutation.mutate(undefined, {
      onSettled: () => {
        setDisconnectDialogOpen(false);
      },
    });
  };

  if (!canManage) {
    return null;
  }

  if (!isConfigured) {
    return (
      <IntegrationNotConfiguredCard
        title="Google Workspace"
        description="Import and manage organization members"
        icon={googleWorkspaceMark}
      />
    );
  }

  if (isLoading) {
    return <IntegrationLoadingCard label="Loading Google Workspace..." />;
  }

  if (isError) return <LoadError label="the Google Workspace connection" retry={refetch} />;

  const statusBadge =
    connectionHealth === 'healthy' ? (
      <Badge variant="outline" className="bg-success/10 text-success border-success/30 text-xs">
        Connected
      </Badge>
    ) : connectionHealth === 'missing_permissions' ? (
      <Badge variant="outline" className="bg-warning/10 text-warning border-warning/30 text-xs">
        Permissions needed
      </Badge>
    ) : (
      <Badge variant="secondary" className="text-xs">
        Not connected
      </Badge>
    );

  return (
    <>
      <IntegrationCardLayout>
        <IntegrationCardHeader
          title="Google Workspace"
          icon={googleWorkspaceMark}
          description={
            connectionHealth === 'disconnected'
              ? reconnect && previous.domain ? `Previously connected to ${previous.domain}` : 'Import and manage organization members'
              : `Domain: ${connectionStatus?.domain || 'Unknown'}`
          }
          badge={statusBadge}
          actions={
            <>
              {connectionHealth === 'disconnected' && (
                <Button
                  size="sm"
                  className={integrationActionButtonClassName}
                  onClick={connectDirectory}
                  disabled={isConnecting}
                >
                  {isConnecting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  {reconnect ? `Reconnect to ${currentOrganization?.name}` : 'Connect'}
                </Button>
              )}

              {connectionHealth === 'healthy' && (
                <>
                  {canSyncDirectory && (
                    <Button
                      size="sm"
                      className={integrationActionButtonClassName}
                      onClick={handleSync}
                      disabled={isSyncing}
                    >
                      {isSyncing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                      )}
                      Sync Directory
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    className={integrationActionButtonClassName}
                    onClick={() => setDisconnectDialogOpen(true)}
                    disabled={disconnectMutation.isPending}
                  >
                    {disconnectMutation.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <Unlink className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Disconnect
                  </Button>
                  <Button variant="ghost" size="sm" className={integrationActionButtonClassName} asChild>
                    <Link to={ORGANIZATION_MEMBERS_PATH}>
                      <Users className="h-3.5 w-3.5 mr-1.5" />
                      Members
                    </Link>
                  </Button>
                </>
              )}

              {connectionHealth === 'missing_permissions' && (
                <>
                  {canSyncDirectory && (
                    <Button
                      size="sm"
                      className={integrationActionButtonClassName}
                      onClick={handleSync}
                      disabled={isSyncing}
                    >
                      {isSyncing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                      )}
                      Sync Directory
                    </Button>
                  )}
                  <Button
                    size="sm"
                    className={integrationActionButtonClassName}
                    onClick={connectExport}
                    disabled={isConnecting}
                  >
                    {isConnecting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <ShieldAlert className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Finish authorization
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className={integrationActionButtonClassName}
                    onClick={() => setDisconnectDialogOpen(true)}
                    disabled={disconnectMutation.isPending}
                  >
                    {disconnectMutation.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <Unlink className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Disconnect
                  </Button>
                </>
              )}
            </>
          }
        />

        <div className="space-y-2 border-t pt-4 text-sm">
          <p className="text-muted-foreground">
            Directory access reads user profiles. Sync refreshes the directory without inviting people.
            Review users in People &amp; access before importing them.
          </p>
          <p className="text-xs text-muted-foreground">
            <WorkspacePermissions />
          </p>
          {connectionStatus?.is_connected && (
            <details>
              <summary className="cursor-pointer font-medium">Review granted permissions</summary>
              {connectionStatus.connected_email && <p className="mt-2">Authorized by {connectionStatus.connected_email}</p>}
              {connectionStatus.scopes?.trim() ? (
                <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-muted-foreground">
                  {Array.from(new Set(connectionStatus.scopes.trim().split(/\s+/))).map(scope =>
                    <li key={scope}>{permissionLabel(scope)} <span className="break-all">{scope}</span></li>)}
                </ul>
              ) : <p>Google did not report the granted permissions.</p>}
            </details>
          )}
          {syncSummary && connectionStatus?.is_connected && <p role="status">{syncSummary}</p>}
        </div>

        {connectionHealth === 'missing_permissions' && (
          <Alert>
            <AlertDescription className="text-sm">
              Directory access is connected. EquipQR still needs Google approval for export
              features (Drive, Docs, and Sheets). Click Finish authorization to grant those
              scopes incrementally without losing directory sync access.
            </AlertDescription>
          </Alert>
        )}

        {connectionHealth === 'disconnected' && (
          <p className="text-xs text-muted-foreground">
            Claimed Workspace domains require explicit import or invitation before members can
            access the organization.
          </p>
        )}
      </IntegrationCardLayout>

      <GoogleWorkspaceDisconnectDialog
        open={disconnectDialogOpen}
        onOpenChange={setDisconnectDialogOpen}
        onConfirm={handleConfirmDisconnect}
        isPending={disconnectMutation.isPending}
      />
    </>
  );
};
