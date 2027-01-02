import { LoadError } from '@/components/common/LoadError';
import { useMemo, useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import Page from '@/components/layout/Page';
import PageHeader from '@/components/layout/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { GoogleWorkspaceMemberPickRow } from '@/features/organization/components/GoogleWorkspaceMemberPickRow';
import { useAuth } from '@/hooks/useAuth';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useSession } from '@/hooks/useSession';
import { useWorkspaceOnboardingState } from '@/hooks/useWorkspaceOnboarding';
import { useAppToast } from '@/hooks/useAppToast';
import {
  getGoogleWorkspaceConnectionStatus,
  listWorkspaceDirectoryUsers,
  selectGoogleWorkspaceMembers,
  syncGoogleWorkspaceUsers,
} from '@/services/google-workspace';
import { generateGoogleWorkspaceAuthUrl, isGoogleWorkspaceConfigured } from '@/services/google-workspace/auth';
import { isConsumerGoogleDomain } from '@/utils/google-workspace';
import {
  getGoogleWorkspaceOAuthErrorMessage,
  withoutGoogleWorkspaceOAuthParams,
} from '@/utils/google-workspace-oauth-errors';
import { googleWorkspace } from '@/lib/queryKeys';
import { useGoogleWorkspaceMemberSelection } from '@/features/organization/hooks/useGoogleWorkspaceMemberSelection';
import { GoogleWorkspaceDisconnectDialog } from '@/features/organization/components/GoogleWorkspaceDisconnectDialog';
import { useGoogleWorkspaceDisconnect } from '@/features/organization/hooks/useGoogleWorkspaceDisconnect';
import { useGoogleWorkspaceManageAccess } from '@/features/organization/hooks/useGoogleWorkspaceManageAccess';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';

import { WorkspacePermissions } from '@/features/organization/components/WorkspacePermissions';
import { announceIntegrationChange } from '@/features/organization/hooks/useIntegrationChanges';

const WorkspaceOnboarding = () => {
  const { user, signOut } = useAuth();
  const { refreshSession } = useSession();
  const { switchOrganization } = useOrganization();
  const { toast } = useAppToast();
  const { formatDate } = useFormatTimestamp();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: onboardingState, isLoading, isError: setupFailed, refetch } = useWorkspaceOnboardingState();

  const [isAdding, setIsAdding] = useState(false);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const switchAccount = async () => {
    setSwitchingAccount(true);
    try {
      await signOut({ scope: 'local' });
      window.location.assign('/auth');
    } catch {
      setSwitchingAccount(false);
      toast({ title: 'Could not sign out. Try again.', variant: 'error' });
    }
  };
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [disconnectDialogOpen, setDisconnectDialogOpen] = useState(false);
  const [selectedEmails, setSelectedEmails] = useState<Set<string>>(new Set());
  const [adminEmails, setAdminEmails] = useState<Set<string>>(new Set());
  const { toggleEmail, toggleAdmin, clearSelection } = useGoogleWorkspaceMemberSelection(
    setSelectedEmails,
    setAdminEmails,
  );

  // Handle OAuth callback parameters
  const gwError = searchParams.get('gw_error');
  const gwSupportRef = searchParams.get('gw_ref');
  const gwConnected = searchParams.get('gw_connected');
  const [gwErrorMessage, setGwErrorMessage] = useState<string | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState(false);

  // Clear query params after displaying them
  useEffect(() => {
    if (gwError || gwConnected) {
      setGwErrorMessage(gwError ? getGoogleWorkspaceOAuthErrorMessage(gwError, gwSupportRef) : null);
      if (gwConnected === 'true' && !gwError) {
        toast({
          title: 'Google Workspace connected',
          description: 'Your organization is now connected to Google Workspace.',
        });
        announceIntegrationChange('google');
        // Refresh data after successful connection
        setPendingSwitch(true);
        void refetch();
        void refreshSession(true);
      }
      // Clear the query params
      setSearchParams(withoutGoogleWorkspaceOAuthParams(searchParams), { replace: true });
    }
  }, [gwError, gwSupportRef, gwConnected, searchParams, setSearchParams, toast, refetch, refreshSession]);

  const isGoogleUser = useMemo(() => {
    const provider = (user?.app_metadata as { provider?: string })?.provider;
    const providers = (user?.app_metadata as { providers?: string[] })?.providers || [];
    return provider === 'google' || providers.includes('google');
  }, [user]);

  const domain = onboardingState?.domain || null;
  const isConsumerDomain = isConsumerGoogleDomain(domain);

  const workspaceOrgId = onboardingState?.workspace_org_id || null;

  const { canManage: canManageWorkspaceDisconnect } = useGoogleWorkspaceManageAccess(workspaceOrgId);
  const disconnectMutation = useGoogleWorkspaceDisconnect(workspaceOrgId ?? undefined);

  const connection = useQuery({
    queryKey: googleWorkspace.connection(workspaceOrgId ?? ''),
    queryFn: () => getGoogleWorkspaceConnectionStatus(workspaceOrgId!),
    enabled: !!workspaceOrgId,
    staleTime: 60 * 1000,
  });

  const connectionStatus = connection.data;
  const directory = useQuery({
    queryKey: googleWorkspace.directoryUsers(workspaceOrgId ?? ''),
    queryFn: () => listWorkspaceDirectoryUsers(workspaceOrgId!),
    enabled: !!workspaceOrgId && connectionStatus?.is_connected,
    staleTime: 60 * 1000,
  });

  const directoryUsers = directory.data ?? [];

  // Only auto-switch to workspace org after OAuth callback
  // Otherwise, let users freely choose their organization
  useEffect(() => {
    // After OAuth callback, switch to workspace org
    if (pendingSwitch && workspaceOrgId) {
      setPendingSwitch(false);
      void Promise.resolve(switchOrganization(workspaceOrgId)).then(switched => {
        if (switched === false) toast({
          title: 'Could not switch organizations',
          description: 'Select the connected organization from the workspace menu before continuing.',
          variant: 'error',
        });
      });
    }
  }, [pendingSwitch, workspaceOrgId, switchOrganization, toast]);

  const handleConnectWorkspace = async () => {
    setIsConnecting(true);
    try {
      // For first-time setup, don't pass organization_id - the callback will create one
      const authUrl = await generateGoogleWorkspaceAuthUrl({
        ...(workspaceOrgId ? { organizationId: workspaceOrgId } : {}),
        redirectUrl: '/dashboard/onboarding/workspace',
        consentMode: 'directory',
      });
      window.location.href = authUrl;
    } catch (error) {
      toast({
        title: 'Failed to start Google Workspace connection',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'error',
      });
      setIsConnecting(false);
    }
  };

  const handleSyncUsers = async () => {
    if (!workspaceOrgId) return;
    setIsSyncing(true);
    try {
      const result = await syncGoogleWorkspaceUsers(workspaceOrgId);
      const revocationSummary =
        result.membersDeactivated > 0 || result.claimsRevoked > 0
          ? ` ${result.membersDeactivated} access revoked, ${result.claimsRevoked} claims revoked.`
          : '';
      toast({
        title: 'Directory synced',
        description: `${result.usersSynced} users loaded.${revocationSummary}`,
      });
      await queryClient.invalidateQueries({ queryKey: googleWorkspace.directoryUsers(workspaceOrgId) });
    } catch (error) {
      toast({
        title: 'Failed to sync users',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleConfirmDisconnect = () => {
    disconnectMutation.mutate(undefined, {
      onSuccess: async () => {
        await refetch();
      },
      onSettled: () => {
        setDisconnectDialogOpen(false);
      },
    });
  };

  const handleAddMembers = async () => {
    if (!workspaceOrgId || !selectedEmails.size || isAdding || directory.isError) return;
    setIsAdding(true);
    try {
      const result = await selectGoogleWorkspaceMembers(
        workspaceOrgId,
        Array.from(selectedEmails),
        Array.from(adminEmails)
      );
      toast({
        title: 'Members added',
        description: `${result.members_added} members added. ${result.admin_applied} admins applied; ${result.admin_pending} pending.`,
      });
      clearSelection();
      await refetch();
    } catch (error) {
      toast({
        title: 'Failed to add members',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsAdding(false);
    }
  };

  if (setupFailed) {
    return <Page><PageHeader title="Workspace Onboarding" /><LoadError label="Workspace setup" retry={refetch} /></Page>;
  }
  if (isLoading) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <PageHeader title="Workspace Onboarding" description="Preparing your Google Workspace setup..." />
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </Page>
    );
  }

  if (!user || !isGoogleUser || !onboardingState || isConsumerDomain) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <PageHeader
          title="Workspace Onboarding"
          description="Google Workspace onboarding is available for business Google accounts."
        />
        <Alert>
          <AlertDescription>
            {user ? 'Your current account cannot start setup. Switch to a business Google account to continue.' : 'Sign in with your Google Workspace account to start setup.'}
          </AlertDescription>
        </Alert>
        <div className="mt-4 flex flex-wrap gap-2">
          {user ? (
            <Button disabled={switchingAccount} onClick={() => void switchAccount()}>
              {switchingAccount ? 'Signing out…' : 'Sign out and switch accounts'}
            </Button>
          ) : (
            <Button asChild><a href="/auth">Sign in</a></Button>
          )}
          <Button variant="outline" asChild><a href="/dashboard">Back to Home</a></Button>
        </div>
      </Page>
    );
  }

  const showConnection = !workspaceOrgId || (!connection.isLoading && !connection.isError);
  const isConnected = showConnection && connectionStatus?.is_connected;
  const showConnectButton = showConnection && !isConnected;

  return (
    <Page maxWidth="7xl" padding="responsive">
      <PageHeader
        title="Workspace Onboarding"
        description={`Set up EquipQR for ${onboardingState.domain}`}
      />

      <div className="space-y-6">
        {/* Error Alert */}
        {gwErrorMessage && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Connection Failed</AlertTitle>
            <AlertDescription>{gwErrorMessage}</AlertDescription>
          </Alert>
        )}

        {workspaceOrgId && connection.isError && <LoadError label="Workspace connection status" retry={connection.refetch} />}
        {workspaceOrgId && connection.isLoading && <p role="status">Checking Workspace connection…</p>}

        {/* Connect Workspace Card */}
        {showConnectButton && (
          <Card>
            <CardHeader>
              <CardTitle>Connect Google Workspace</CardTitle>
              <CardDescription>
                Connect your Google Workspace to set up your organization and import users.
                Only Google Workspace administrators can complete this step.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!isGoogleWorkspaceConfigured() && (
                <Alert variant="destructive">
                  <AlertDescription>
                    Google Workspace integration is not configured. Contact your administrator.
                  </AlertDescription>
                </Alert>
              )}

              <Button 
                onClick={handleConnectWorkspace} 
                disabled={!isGoogleWorkspaceConfigured() || isConnecting}
              >
                {isConnecting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Connecting...
                  </>
                ) : (
                  'Connect Google Workspace'
                )}
              </Button>

              <p className="text-sm text-muted-foreground">
                Google will ask to let EquipQR read your Workspace directory profiles. <WorkspacePermissions />
              </p>
            </CardContent>
          </Card>
        )}

        {/* Connected Status + Sync Card */}
        {isConnected && (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-success" />
                  Google Workspace Connected
                </CardTitle>
                <CardDescription>
                  Your organization is connected to Google Workspace.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2 text-sm text-muted-foreground">
                  <div>Connected domain: {connectionStatus.domain}</div>
                  <div>Connected on: {connectionStatus.connected_at ? formatDate(connectionStatus.connected_at) : 'Unknown'}</div>
                </div>
                
                <div className="pt-4 border-t">
                  {canManageWorkspaceDisconnect ? (
                    <>
                      <p className="text-sm font-medium mb-2">Disconnect Google Workspace</p>
                      <Button 
                        variant="outline" 
                        size="sm"
                        onClick={() => setDisconnectDialogOpen(true)}
                        disabled={disconnectMutation.isPending}
                      >
                        {disconnectMutation.isPending ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Disconnecting...
                          </>
                        ) : (
                          'Disconnect Google Workspace'
                        )}
                      </Button>
                      <p className="text-xs text-muted-foreground mt-2">
                        Disconnect removes OAuth credentials, clears the cached directory snapshot, and
                        releases your domain claim so you can start Google Workspace onboarding from the
                        beginning.
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Only organization owners and admins can disconnect Google Workspace.
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Sync Directory Users</CardTitle>
                <CardDescription>
                  Sync your Google Workspace directory and select the members you want to add.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Button onClick={handleSyncUsers} disabled={isSyncing || isAdding}>
                  {isSyncing ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Syncing...
                    </>
                  ) : (
                    'Sync Directory'
                  )}
                </Button>

                {directory.isError ? (
                  <LoadError label="Workspace directory users" retry={directory.refetch} />
                ) : directory.isLoading ? (
                  <p role="status">Loading directory users…</p>
                ) : directoryUsers.length === 0 ? (
                  <p>No users are listed yet. Sync the directory to check for new members.</p>
                ) : (
                  <>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Include</TableHead>
                          <TableHead>Email</TableHead>
                          <TableHead>Name</TableHead>
                          <TableHead>Make Admin</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {directoryUsers.map((dirUser) => {
                          const email = dirUser.primary_email;
                          const isSelected = selectedEmails.has(email);
                          const isAdmin = adminEmails.has(email);
                          return (
                            <GoogleWorkspaceMemberPickRow
                              key={dirUser.id}
                              email={email}
                              isSelected={isSelected}
                              isAdmin={isAdmin}
                              onToggleSelected={toggleEmail}
                              disabled={isAdding || isSyncing}
                              onToggleAdmin={toggleAdmin}
                              adminAriaLabel={`Make admin ${email}`}
                            >
                              <TableCell>{email}</TableCell>
                              <TableCell>{dirUser.full_name || '-'}</TableCell>
                            </GoogleWorkspaceMemberPickRow>
                          );
                        })}
                      </TableBody>
                    </Table>

                    <Button
                      onClick={handleAddMembers}
                      disabled={isAdding || isSyncing || selectedEmails.size === 0}
                    >
                      {isAdding ? 'Adding members…' : 'Add Selected Members'}
                    </Button>
                  </>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>

      <GoogleWorkspaceDisconnectDialog
        open={disconnectDialogOpen && canManageWorkspaceDisconnect}
        onOpenChange={setDisconnectDialogOpen}
        onConfirm={handleConfirmDisconnect}
        isPending={disconnectMutation.isPending}
      />
    </Page>
  );
};

export default WorkspaceOnboarding;
