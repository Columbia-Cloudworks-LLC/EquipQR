import { useOrganization } from '@/contexts/OrganizationContext';
import { useOrganizationIntegrationOAuthCallbacks } from '@/features/organization/hooks/useOrganizationIntegrationOAuthCallbacks';
import OrganizationIntegrationsPanel from '@/features/organization/components/OrganizationIntegrationsPanel';
import { OrganizationHubPage } from '@/features/organization/components/OrganizationHubPage';
import { isShopAdmin } from '@/components/settings/settingsRoutes';

const OrganizationIntegrations = () => {
  const { currentOrganization, isLoading } = useOrganization();
  useOrganizationIntegrationOAuthCallbacks();

  const currentUserRole: 'owner' | 'admin' | 'member' =
    currentOrganization?.userRole || 'member';

  return (
    <OrganizationHubPage
      organization={currentOrganization}
      isLoading={isLoading}
      title="Integrations"
      description={(name) => `Connect third-party services for ${name}`}
      hasAccess={isShopAdmin(currentOrganization)}
    >
      {() => (
        <OrganizationIntegrationsPanel currentUserRole={currentUserRole} />
      )}
    </OrganizationHubPage>
  );
};

export default OrganizationIntegrations;
