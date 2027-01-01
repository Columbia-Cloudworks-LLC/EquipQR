import { InvitationDelivery } from './InvitationDelivery';
import { Badge } from '@/components/ui/badge';
import { UnifiedMemberRole } from './UnifiedMemberRole';
import { UnifiedMemberPermissionRows } from '@/features/organization/components/UnifiedMemberPermissionRows';
import { UnifiedMemberAvatar } from '@/features/organization/components/UnifiedMemberAvatar';
import { UnifiedMemberRowActions } from '@/features/organization/components/UnifiedMemberRowActions';
import type { UnifiedMembersListViewProps } from '@/features/organization/components/unifiedMembersListViewProps';
import {
  getUnifiedMemberStatusBadgeVariant,
  getStatusIcon,
  getStatusLabel,
} from '@/features/organization/utils/unifiedMemberPresentation';

export function UnifiedMembersMobileList({
  unifiedMembers,
  canManageMembers,
  currentUserId,
  resendPending,
  cancelPending,
  removePending,
  revokeGwsPending,
  mergePending,
  permissionContext,
  partsManagerUserIds,
  partsConsumerUserIds,
  quickBooksPending,
  partsManagerPending,
  partsConsumerPending,
  onRoleChange,
  onQuickBooksToggle,
  onPartsManagerToggle,
  onPartsConsumerToggle,
  onResendInvitation,
  onCancelInvitation,
  onRevokeGwsClaim,
  onRequestDataMerge,
  onRemoveMember,
}: UnifiedMembersListViewProps) {
  return (
    <div className="@min-[60rem]:hidden space-y-3">
      {unifiedMembers.map((member) => (
        <div key={member.id} className="border-b pb-3 last:border-b-0 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <UnifiedMemberAvatar member={member} />
              <div className="min-w-0">
                {member.email && (member.name === 'Pending Invite' || member.name === 'Pending (Google Workspace)') ? (
                  <p className="text-sm font-medium wrap-anywhere">{member.email}</p>
                ) : (
                  <>
                    <p className="text-sm font-medium wrap-anywhere">{member.name}</p>
                    <p className="text-xs text-muted-foreground wrap-anywhere">{member.email}</p>
                  </>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <UnifiedMemberRowActions
                member={member}
                canManageMembers={canManageMembers}
                currentUserId={currentUserId}
                resendPending={resendPending}
                cancelPending={cancelPending}
                removePending={removePending}
                revokeGwsPending={revokeGwsPending}
                mergePending={mergePending}
                onResendInvitation={onResendInvitation}
                onCancelInvitation={onCancelInvitation}
                onRevokeGwsClaim={onRevokeGwsClaim}
                onRequestDataMerge={onRequestDataMerge}
                onRemoveMember={onRemoveMember}
              />
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <UnifiedMemberRole member={member} canManageMembers={canManageMembers} onRoleChange={onRoleChange} compact />
            <Badge variant={getUnifiedMemberStatusBadgeVariant(member.status)} className="capitalize text-xs">
              <div className="flex items-center gap-1">
                {getStatusIcon(member.status)}
                {getStatusLabel(member.status)}
              </div>
            </Badge>
          </div>
            {canManageMembers && (
              <InvitationDelivery member={member} onRetry={onResendInvitation} busy={resendPending} />
            )}
          <UnifiedMemberPermissionRows
            member={member}
            context={permissionContext}
            isPartsManager={member.userId ? partsManagerUserIds.has(member.userId) : false}
            isPartsConsumer={member.userId ? partsConsumerUserIds.has(member.userId) : false}
            quickBooksPending={quickBooksPending}
            partsManagerPending={partsManagerPending}
            partsConsumerPending={partsConsumerPending}
            onQuickBooksToggle={onQuickBooksToggle}
            onPartsManagerToggle={onPartsManagerToggle}
            onPartsConsumerToggle={onPartsConsumerToggle}
            layout="mobile"
          />
        </div>
      ))}
    </div>
  );
}
