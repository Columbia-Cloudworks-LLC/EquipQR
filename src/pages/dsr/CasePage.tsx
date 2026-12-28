import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { Button } from '@/components/ui/button';
import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import Page from '@/components/layout/Page';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useOrganization } from '@/contexts/OrganizationContext';
import { isShopAdmin } from '@/components/settings/settingsRoutes';
import { usePermissions } from '@/hooks/usePermissions';
import { useDsrCase, useDsrMutation } from '@/features/dsr/hooks/useDsrCase';
import { DsrCaseWorkspace } from '@/features/dsr/components/DsrCaseWorkspace';
import { DsrQueueRail } from '@/features/dsr/components/DsrQueueRail';
import { DsrAdminAccessGate } from '@/features/dsr/components/DsrAdminAccessGate';

function DSRCasePage() {
  useDocumentTitle('Privacy request');
  const { requestId } = useParams();
  const { currentOrganization } = useOrganization();
  const { canManageOrganization } = usePermissions();
  const canManageDsr = isShopAdmin(currentOrganization) && canManageOrganization();
  const organizationId = canManageDsr ? currentOrganization?.id ?? null : null;
  const caseQuery = useDsrCase(organizationId, requestId ?? null);
  const mutation = useDsrMutation(organizationId, requestId ?? null);

  let gateContent: React.ReactNode;

  if (caseQuery.isLoading) {
    gateContent = (
      <Page maxWidth="7xl" padding="responsive">
        <p className="text-sm text-muted-foreground">Loading case...</p>
      </Page>
    );
  } else if (caseQuery.isError || !caseQuery.data?.request) {
    gateContent = (
      <Page maxWidth="7xl" padding="responsive">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Case not available</AlertTitle>
          <AlertDescription>
            {caseQuery.isError ? 'Unable to load the request.' : 'Request not found in this organization.'}
          </AlertDescription>
        </Alert>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {caseQuery.isError && <Button onClick={() => void caseQuery.refetch()}>Try again</Button>}
          <Link to="/dashboard/dsr" className="underline">Back to privacy requests</Link>
        </div>
      </Page>
    );
  } else {
    const { request, events } = caseQuery.data;
    const queueRequests = request ? [request] : [];
    gateContent = (
      <Page maxWidth="7xl" padding="responsive">
        <h1 data-route-heading="true" tabIndex={-1} className="text-2xl font-semibold">Privacy request</h1>
        <Link to="/dashboard/dsr" className="mb-4 inline-flex min-h-11 items-center underline">Back to all requests</Link>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <DsrQueueRail requests={queueRequests} selectedRequestId={request.id} />
          <DsrCaseWorkspace
            key={request.id}
            request={request}
            events={events}
            canManageDsr={canManageDsr}
            pending={mutation.isPending}
            onMutate={async (action, payload) => {
              await mutation.mutateAsync({
                action,
                expectedUpdatedAt: request.updated_at,
                payload,
              });
            }}
          />
        </div>
      </Page>
    );
  }

  return (
    <DsrAdminAccessGate
      hasOrganization={Boolean(currentOrganization)}
      canManageDsr={canManageDsr}
      noOrganizationDescription="Select an organization to open the case workspace."
      restrictedDescription="Only organization owners/admins can access this case workspace."
    >
      {gateContent}
    </DsrAdminAccessGate>
  );
}

export default DSRCasePage;
