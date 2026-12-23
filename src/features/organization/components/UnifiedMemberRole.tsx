import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getRoleBadgeVariant } from '@/utils/badgeVariants';
import type { UnifiedMember } from '../utils/buildUnifiedMembers';
import type { UnifiedMembersListViewProps } from './unifiedMembersListViewProps';

type Props = Pick<UnifiedMembersListViewProps, 'canManageMembers' | 'onRoleChange'> & {
  member: UnifiedMember;
  compact?: boolean;
};

export function UnifiedMemberRole({ member, canManageMembers, onRoleChange, compact }: Props) {
  if (!canManageMembers || member.organizationRole === 'owner' || member.type !== 'member') {
    return (
      <Badge variant={getRoleBadgeVariant(member.organizationRole)} className={compact ? 'capitalize text-xs' : 'capitalize'}>
        {member.organizationRole}
      </Badge>
    );
  }

  return (
    <Select value={member.organizationRole} onValueChange={role => {
      if (role === 'admin' || role === 'member') onRoleChange(member.id, role);
    }}>
      <SelectTrigger aria-label={`Role for ${member.name || member.email}`} className={compact ? 'w-24 h-7 text-xs' : 'w-24 h-8'}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="admin">Admin</SelectItem>
        <SelectItem value="member">Member</SelectItem>
      </SelectContent>
    </Select>
  );
}
