import { LoadError } from '@/components/common/LoadError';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useOrganizationMembersQuery } from '@/features/organization/hooks/useOrganizationMembers';
import { useIncomingWorkspaceMergeRequests } from '@/features/organization/hooks/useIncomingWorkspaceMergeRequests';
import { usePagePermissions } from '@/hooks/usePagePermissions';
import { OrganizationHubPage } from '@/features/organization/components/OrganizationHubPage';
import UnifiedMembersList from '@/features/organization/components/UnifiedMembersList';
import { PendingProvisionedStaffCard } from '@/features/onboarding/components/PendingProvisionedStaffCard';
import { AccessRequests } from '@/features/equipment/passport/AccessRequests';
import { isShopAdmin } from '@/components/settings/settingsRoutes';

const OrganizationMembers = () => {
  const { currentOrganization, isLoading } = useOrganization();
  const { data: members = [], isLoading: membersLoading, isError, refetch } = useOrganizationMembersQuery(
    isShopAdmin(currentOrganization) ? currentOrganization?.id || '' : '',
  );
  const permissions = usePagePermissions(currentOrganization);
  const incomingMergeRequests = useIncomingWorkspaceMergeRequests(currentOrganization?.id);

  const currentUserRole: 'owner' | 'admin' | 'member' = currentOrganization?.userRole || 'member';

  return (
    <OrganizationHubPage
      organization={currentOrganization}
      isLoading={isLoading}
      title="People & access"
      description={(name) => `Invite teammates and import users from Google Workspace for ${name}.`}
      hasAccess={isShopAdmin(currentOrganization)}
      incomingMergeRequests={incomingMergeRequests}
    >
      {(organization) => (
        <>
          {currentUserRole !== 'member' && !organization.isSupportAccess && (
            <AccessRequests key={organization.id} org={organization.id} />
          )}
          {isError ? <LoadError label="the team roster" retry={refetch} /> : (
            <UnifiedMembersList
              key={organization.id}
              members={members}
              organizationId={organization.id}
              currentUserRole={currentUserRole}
              isLoading={membersLoading}
              canInviteMembers={!!permissions?.canInviteMembers}
            />
          )}

          <PendingProvisionedStaffCard
            organizationId={organization.id}
            canRevoke={!organization.isSupportAccess}
          />
        </>
      )}
    </OrganizationHubPage>
  );
};

export default OrganizationMembers;
