import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { LoadError } from '@/components/common/LoadError';
import { ShieldCheck } from 'lucide-react';
import Page from '@/components/layout/Page';
import { useOrganization } from '@/contexts/OrganizationContext';
import { isShopAdmin } from '@/components/settings/settingsRoutes';
import { usePermissions } from '@/hooks/usePermissions';
import { useDsrQueue } from '@/features/dsr/hooks/useDsrQueue';
import { DsrQueueRail } from '@/features/dsr/components/DsrQueueRail';
import { DsrAdminAccessGate } from '@/features/dsr/components/DsrAdminAccessGate';

function DSRCockpitPage() {
  useDocumentTitle('Privacy requests');
  const { currentOrganization } = useOrganization();
  const { canManageOrganization } = usePermissions();
  const canManageDsr = isShopAdmin(currentOrganization) && canManageOrganization();
  const organizationId = canManageDsr ? currentOrganization?.id ?? null : null;
  const queueQuery = useDsrQueue(organizationId);

  return (
    <DsrAdminAccessGate
      hasOrganization={Boolean(currentOrganization)}
      canManageDsr={canManageDsr}
      noOrganizationDescription="Select an organization to view the DSR cockpit."
      restrictedDescription="Only organization owners/admins can access this cockpit."
    >
    <Page maxWidth="7xl" padding="responsive">
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-7 w-7 text-primary" />
          <div>
            <h1 data-route-heading="true" tabIndex={-1} className="text-2xl sm:text-3xl font-bold tracking-tight">Privacy requests</h1>
            <p className="text-sm sm:text-base text-muted-foreground">
              Select a request to review its due date, history and next steps.
            </p>
          </div>
        </div>

        {queueQuery.isError ? (
          <LoadError label="privacy requests" retry={queueQuery.refetch} />
        ) : queueQuery.isLoading ? (
          <p role="status">Loading privacy requests…</p>
        ) : (
          <DsrQueueRail requests={queueQuery.data ?? []} />
        )}
      </div>
    </Page>
    </DsrAdminAccessGate>
  );
}

export default DSRCockpitPage;
