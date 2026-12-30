import { useDocumentTitle } from '@/hooks/useDocumentTitle';
/**
 * Audit Log Page
 *
 * Dedicated, organization-scoped audit surface buried under Organization
 * settings (issue #1122). Owner/admin only — audit data is sensitive
 * high-privilege information and is never mixed with operational pages or
 * general data exports. Uses the Logflare-style explorer (issue #641):
 * timeline histogram on top, dense severity-tagged list below, persistent
 * detail panel on the right, with a dedicated CSV / JSON export path.
 */

import React, { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { History, AlertCircle, ShieldAlert } from 'lucide-react';
import Page from '@/components/layout/Page';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useAuth } from '@/hooks/useAuth';
import { useOrganization } from '@/contexts/OrganizationContext';
import { isShopAdmin } from '@/components/settings/settingsRoutes';
import { AuditExplorer } from '@/components/audit/explorer';
import { AUDIT_ENTITY_TYPES, type AuditEntityType, type AuditLogFilters } from '@/types/audit';

/**
 * Audit Log Page Component
 */
function AuditLog() {
  useDocumentTitle('Audit Log');
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  // Deep links from detail pages, e.g. ?entityType=work_order&entityId=<uuid>.
  const initialFilters = useMemo<Omit<AuditLogFilters, 'dateFrom' | 'dateTo'>>(() => {
    const entityTypeParam = searchParams.get('entityType');
    const entityId = searchParams.get('entityId') ?? undefined;
    const entityType = (Object.values(AUDIT_ENTITY_TYPES) as string[]).includes(
      entityTypeParam ?? '',
    )
      ? (entityTypeParam as AuditEntityType)
      : undefined;
    return { entityType, entityId };
  }, [searchParams]);

  if (!currentOrganization) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <h1 data-route-heading="true" tabIndex={-1} className="font-semibold">No Organization Selected</h1>
          <AlertDescription>
            Please select an organization to view the audit log.
          </AlertDescription>
        </Alert>
      </Page>
    );
  }

  const isAdmin =
    isShopAdmin(currentOrganization);

  if (!isAdmin) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <Alert variant="destructive">
          <ShieldAlert className="h-4 w-4" />
          <h1 data-route-heading="true" tabIndex={-1} className="font-semibold">Access Denied</h1>
          <AlertDescription>
            The audit log contains sensitive, high-privilege information and is only available to
            organization owners and administrators.
          </AlertDescription>
        </Alert>
      </Page>
    );
  }

  const layoutScope = user?.id ? user.id + ':' + currentOrganization.id : undefined;
  return (
    <Page maxWidth="full" padding="responsive">
      <div className="space-y-5">
        {/* Header */}
        <div className="flex items-center gap-2">
          <History className="h-7 w-7 text-primary shrink-0" />
          <div>
            <h1 data-route-heading="true" tabIndex={-1} className="text-2xl font-bold leading-tight">Audit Log</h1>
            <p className="text-sm text-muted-foreground">
              Review recorded activity in this organization. Filter by date, person or action and select an event to see its details.
            </p>
          </div>
        </div>

        {/* Customizable dashboard: key metrics, timeline, and events (#1166) */}
        <AuditExplorer
          key={layoutScope ?? currentOrganization.id}
          layoutScope={layoutScope}
          organizationId={currentOrganization.id}
          initialFilters={initialFilters}
          onRecordFilterChange={({ entityId, entityType }) => {
            const next = new URLSearchParams(searchParams);
            if (entityId) next.set('entityId', entityId);
            else next.delete('entityId');
            if (entityType && entityType !== 'all') next.set('entityType', entityType);
            else next.delete('entityType');
            setSearchParams(next, { replace: true });
          }}
        />
      </div>
    </Page>
  );
}

export default AuditLog;
