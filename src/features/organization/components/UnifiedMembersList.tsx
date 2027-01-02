/**
 * Unified Members List Component
 *
 * This component displays organization members and invitations in a unified view.
 */

import { Link } from 'react-router-dom';
import { LoadError } from '@/components/common/LoadError';
import React, { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { UserPlus, Users } from 'lucide-react';

import { useOrganizationInvitations, useResendInvitation, useCancelInvitation } from '@/features/organization/hooks/useOrganizationInvitations';
import { useUpdateMemberRole, useRemoveMember } from '@/features/organization/hooks/useOrganizationMembers';
import { useRequestWorkspaceMerge } from '@/features/organization/hooks/useWorkspacePersonalOrgMerge';
import { useGoogleWorkspaceMemberClaims, useRevokeGoogleWorkspaceMemberClaim } from '@/features/organization/hooks/useGoogleWorkspaceMemberClaims';
import { useGoogleWorkspaceConnectionStatus } from '@/features/organization/hooks/useGoogleWorkspaceConnectionStatus';
import { useUpdateQuickBooksPermission } from '@/hooks/useQuickBooksAccess';
import {
  useAddPartsManager,
  usePartsManagers,
  useRemovePartsManager,
} from '@/features/inventory/hooks/usePartsManagers';
import {
  useAddPartsConsumer,
  usePartsConsumers,
  useRemovePartsConsumer,
} from '@/features/inventory/hooks/usePartsConsumers';
import { useAuth } from '@/hooks/useAuth';
import { GoogleWorkspaceMemberImportSheet } from './GoogleWorkspaceMemberImportSheet';
import type { OrganizationMember } from '@/features/organization/types/organization';
import { SimplifiedInvitationDialog } from './SimplifiedInvitationDialog';
import { toast } from 'sonner';
import { isQuickBooksEnabled } from '@/lib/flags';
import { buildUnifiedMembers } from '@/features/organization/utils/buildUnifiedMembers';
import { UnifiedMembersDesktopTable } from '@/features/organization/components/UnifiedMembersDesktopTable';
import { UnifiedMembersMobileList } from '@/features/organization/components/UnifiedMembersMobileList';

interface UnifiedMembersListProps {
  members: OrganizationMember[];
  organizationId: string;
  currentUserRole: 'owner' | 'admin' | 'member';
  isLoading: boolean;
  canInviteMembers: boolean;
}

const UnifiedMembersList: React.FC<UnifiedMembersListProps> = ({
  members,
  organizationId,
  currentUserRole,
  isLoading,
  canInviteMembers,
}) => {
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [importSheetOpen, setImportSheetOpen] = useState(false);

  const { isConnected: isGwsConnected, domain: gwsDomain } = useGoogleWorkspaceConnectionStatus({
    organizationId,
    enabled: canInviteMembers,
  });

  const invitationsQuery = useOrganizationInvitations(organizationId);
  const claimsQuery = useGoogleWorkspaceMemberClaims(organizationId);
  const { data: invitations = [] } = invitationsQuery;
  const { data: gwsClaims = [] } = claimsQuery;
  const resendInvitation = useResendInvitation(organizationId);
  const cancelInvitation = useCancelInvitation(organizationId);
  const updateMemberRole = useUpdateMemberRole(organizationId);
  const removeMember = useRemoveMember(organizationId);
  const revokeGwsClaim = useRevokeGoogleWorkspaceMemberClaim(organizationId);
  const updateQuickBooksPermission = useUpdateQuickBooksPermission(organizationId);
  const managersQuery = usePartsManagers(organizationId);
  const consumersQuery = usePartsConsumers(organizationId);
  const { data: partsManagers = [] } = managersQuery;
  const { data: partsConsumers = [] } = consumersQuery;
  const addPartsManager = useAddPartsManager();
  const removePartsManager = useRemovePartsManager();
  const addPartsConsumer = useAddPartsConsumer();
  const removePartsConsumer = useRemovePartsConsumer();
  const requestWorkspaceMerge = useRequestWorkspaceMerge();
  const { user } = useAuth();

  const canManageMembers = currentUserRole === 'owner' || currentUserRole === 'admin';
  const isOwner = currentUserRole === 'owner';
  const activeMembers = members.filter(member => member.status === 'active');
  const canManagePartsManagers = canManageMembers;
  const canManagePartsConsumers = canManageMembers;
  const quickBooksEnabled = isQuickBooksEnabled();

  const partsManagerUserIds = useMemo(
    () => new Set(partsManagers.map((manager) => manager.user_id)),
    [partsManagers],
  );

  const partsConsumerUserIds = useMemo(
    () => new Set(partsConsumers.map((consumer) => consumer.user_id)),
    [partsConsumers],
  );

  const unifiedMembers = useMemo(
    () => buildUnifiedMembers({ members, invitations, gwsClaims }),
    [members, invitations, gwsClaims],
  );

  const handleRoleChange = async (memberId: string, newRole: 'admin' | 'member') => {
    // The mutation reports the result and reconciles the roster.
    await updateMemberRole.mutateAsync({ memberId, newRole }).catch(() => undefined);
  };

  const handleRemoveMember = async (memberId: string, memberName: string) => {
    if (!user || memberId === user.id || removeMember.isPending) return;
    if (!window.confirm(`Remove ${memberName} from this organization? They will lose access. Teams they manage may transfer to the organization owner.`)) return;
    // The mutation reports the outcome, including any team transfers.
    await removeMember.mutateAsync(memberId).catch(() => undefined);
  };

  const handleRevokeGwsClaim = async (claimId: string) => {
    try {
      await revokeGwsClaim.mutateAsync(claimId);
    } catch {
      // Error already handled by mutation
    }
  };

  const handleQuickBooksToggle = async (userId: string, canManage: boolean) => {
    if (!isOwner || !quickBooksEnabled) {
      toast.error('You do not have permission to manage QuickBooks access');
      return;
    }

    await updateQuickBooksPermission.mutateAsync({
      targetUserId: userId,
      canManageQuickBooks: canManage,
    });
  };

  const handlePartsManagerToggle = async (userId: string, isPartsManager: boolean) => {
    if (!canManagePartsManagers) {
      toast.error('You do not have permission to manage Parts Managers');
      return;
    }

    if (isPartsManager) {
      await addPartsManager.mutateAsync({ organizationId, userId });
      return;
    }

    await removePartsManager.mutateAsync({ organizationId, userId });
  };

  const handlePartsConsumerToggle = async (userId: string, isPartsConsumer: boolean) => {
    if (!canManagePartsConsumers) {
      toast.error('You do not have permission to manage Parts Consumers');
      return;
    }

    if (isPartsConsumer) {
      await addPartsConsumer.mutateAsync({ organizationId, userId });
      return;
    }

    await removePartsConsumer.mutateAsync({ organizationId, userId });
  };

  const permissionContext = {
    isOwner,
    quickBooksEnabled,
    canManagePartsManagers,
    canManagePartsConsumers,
  };

  const permissionProps = {
    permissionContext,
    partsManagerUserIds,
    partsConsumerUserIds,
    quickBooksPending: updateQuickBooksPermission.isPending,
    partsManagerPending: addPartsManager.isPending || removePartsManager.isPending,
    partsConsumerPending: addPartsConsumer.isPending || removePartsConsumer.isPending,
    onQuickBooksToggle: handleQuickBooksToggle,
    onPartsManagerToggle: handlePartsManagerToggle,
    onPartsConsumerToggle: handlePartsConsumerToggle,
  };

  const handleRequestDataMerge = (member: { userId?: string }) => {
    if (!member.userId) {
      return;
    }

    requestWorkspaceMerge.mutate({
      workspaceOrgId: organizationId,
      targetUserId: member.userId,
    });
  };

  const rosterQueries = [invitationsQuery, claimsQuery, managersQuery, consumersQuery];
  const failed = rosterQueries.filter(query => query.isError);
  if (failed.length > 0) {
    return <LoadError label="invitations and member permissions" retry={() => {
      failed.forEach(query => void query.refetch());
    }} />;
  }

  if (isLoading || rosterQueries.some(query => query.isLoading)) {
    return (
      <Card>
        <CardContent className="pt-4">
          <div className="text-center py-6 sm:py-8">
            <div className="text-xs sm:text-sm text-muted-foreground">Loading members...</div>
          </div>
        </CardContent>
      </Card>
    );
  }

  const memberListProps = {
    unifiedMembers,
    canManageMembers,
    currentUserId: user?.id,
    resendPending: resendInvitation.isPending,
    cancelPending: cancelInvitation.isPending,
    removePending: removeMember.isPending,
    revokeGwsPending: revokeGwsClaim.isPending,
    mergePending: requestWorkspaceMerge.isPending,
    onRoleChange: handleRoleChange,
    onResendInvitation: resendInvitation.mutate,
    onCancelInvitation: cancelInvitation.mutate,
    onRevokeGwsClaim: handleRevokeGwsClaim,
    onRequestDataMerge: handleRequestDataMerge,
    onRemoveMember: handleRemoveMember,
  };

  return (
    <Card>
      <CardHeader className="pb-3 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <CardTitle className="text-base sm:text-lg">
            Team roster ({unifiedMembers.length})
          </CardTitle>
          {canInviteMembers && (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              {isGwsConnected && (
                <Button
                  onClick={() => setImportSheetOpen(true)}
                  size="sm"
                  variant="outline"
                  className="w-full sm:w-auto justify-center"
                >
                  <Users className="h-4 w-4 sm:mr-2" />
                  Import from Google
                </Button>
              )}
              <Button
                onClick={() => setInviteDialogOpen(true)}
                size="sm"
                className="w-full sm:w-auto justify-center"
              >
                <UserPlus className="h-4 w-4 sm:mr-2" />
                Invite Member
              </Button>
            </div>
          )}
        </div>
        {canInviteMembers && isOwner && activeMembers.length === 1 && (
          <p className="text-sm text-muted-foreground">
            You can run the shop yourself. To add someone, choose Invite Member and enter their email.
            Google Workspace import is optional. Joining leaves existing assignments unchanged.
          </p>
        )}
        {canInviteMembers && isOwner && activeMembers.length === 2 && activeMembers.some(m => m.role === 'member') && (
          <p className="text-sm text-muted-foreground">
            To assign jobs, open <Link className="underline" to="/dashboard/teams">Teams</Link> and
            add your new member to the machine’s team as a technician or manager.
          </p>
        )}
      </CardHeader>
      <CardContent className="px-3 sm:px-6">
        {unifiedMembers.length === 0 ? (
          <div className="text-center py-8 px-2">
            <Users className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
            <h3 className="text-sm font-semibold mb-1">No members yet</h3>
            <p className="text-sm text-muted-foreground mb-4">
              {canInviteMembers
                ? 'Invite members to start building your team.'
                : 'No members in this organization yet.'
              }
            </p>
            {canInviteMembers && (
              <div className="flex flex-col gap-2 max-w-sm mx-auto sm:flex-row sm:justify-center">
                {isGwsConnected && (
                  <Button onClick={() => setImportSheetOpen(true)} variant="outline" className="w-full sm:w-auto">
                    <Users className="h-4 w-4 mr-2" />
                    Import from Google
                  </Button>
                )}
                <Button onClick={() => setInviteDialogOpen(true)} className="w-full sm:w-auto">
                  <UserPlus className="h-4 w-4 mr-2" />
                  Invite Member
                </Button>
              </div>
            )}
          </div>
        ) : (
          <TooltipProvider>
            <div className="@container">
              <UnifiedMembersDesktopTable {...memberListProps} {...permissionProps} />
              <UnifiedMembersMobileList {...memberListProps} {...permissionProps} />
            </div>
          </TooltipProvider>
        )}

        {inviteDialogOpen && (
          <SimplifiedInvitationDialog key={organizationId} open onOpenChange={setInviteDialogOpen} />
        )}

        {isGwsConnected && importSheetOpen && (
          <GoogleWorkspaceMemberImportSheet
            open={importSheetOpen}
            onOpenChange={setImportSheetOpen}
            organizationId={organizationId}
            domain={gwsDomain}
          />
        )}
      </CardContent>
    </Card>
  );
};

export default UnifiedMembersList;
