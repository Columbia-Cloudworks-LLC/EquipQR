import { LoadError } from '@/components/common/LoadError';
import React, { useState, useCallback, useMemo } from 'react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import Page from '@/components/layout/Page';
import PageHeader from '@/components/layout/PageHeader';
import { ReportExportModule } from '@/features/reports/components/ReportExportModule';
import { ReportsStatusStrip } from '@/features/reports/components/ReportsStatusStrip';
import { ReportsConsoleState } from '@/features/reports/components/ReportsConsoleState';
import { useReportRecordCount, useReportExportDialog } from '@/features/reports/hooks/useReportExport';
import { useScopedExportTeamIds } from '@/features/reports/hooks/useScopedExportTeamIds';
import { useWorkOrderExcelExport, useWorkOrderExcelCount } from '@/features/work-orders/hooks/useWorkOrderExcelExport';
import { useGoogleWorkspaceConnectionStatus } from '@/features/organization/hooks/useGoogleWorkspaceConnectionStatus';
import { canAccessScopedReportsExport } from '@/features/work-orders/utils/workOrderExportAccess';
import { saveColumnPreferences } from '@/features/reports/utils/column-preferences';

import {
  REPORT_CARDS,
  FEATURED_REPORT_CARD,
  getReportsByCategory,
} from '@/features/reports/constants/reportColumns';
import type { ReportType, ExportFilters } from '@/features/reports/types/reports';
import type { WorkOrderExcelFilters, WorksheetKey } from '@/features/work-orders/types/workOrderExcel';

/**
 * Reports Page - Fleet Export Console (admin) or scoped work-order export (requestor/viewer)
 */
const Reports: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const { hasRole } = usePermissions();
  const { teamMemberships, isLoading: teamsLoading } = useTeamMembership();

  const [exportingReportType, setExportingReportType] = useState<ReportType | null>(null);
  const [filters] = useState<ExportFilters>({});
  const [excelFilters] = useState<WorkOrderExcelFilters>({ dateField: 'created_date' });
  const isOrgAdmin = hasRole(['owner', 'admin']);
  const { teamIds: scopedTeamIds, isLoading: scopedTeamsLoading } = useScopedExportTeamIds(isOrgAdmin);
  const scopeReady = isOrgAdmin || !scopedTeamsLoading;
  const canAccessReports = !teamsLoading && canAccessScopedReportsExport(isOrgAdmin, teamMemberships);
  const reportAudience = isOrgAdmin ? 'admin' : 'scoped';

  const scopedTeamFilter = isOrgAdmin ? undefined : scopedTeamIds;

  const adminOrgId = isOrgAdmin && canAccessReports ? currentOrganization?.id : undefined;
  const equipmentCount = useReportRecordCount('equipment', adminOrgId, filters);
  const inventoryCount = useReportRecordCount('inventory', adminOrgId, filters);
  const scansCount = useReportRecordCount('scans', adminOrgId, filters);
  const operatorCheckinsCount = useReportRecordCount('operator-check-ins', adminOrgId, filters);
  const quickFormsCount = useReportRecordCount('quick-forms', adminOrgId, filters);
  const alternateGroupsCount = useReportRecordCount('alternate-groups', adminOrgId, filters);
  const workOrdersCount = useReportRecordCount(
    'work-orders',
    currentOrganization?.id,
    filters,
    scopedTeamFilter,
    { scopeReady: scopeReady && canAccessReports },
  );
  const workOrdersDetailedCount = useWorkOrderExcelCount(adminOrgId, excelFilters);

  const { bulkExport, isBulkExporting } = useWorkOrderExcelExport(
    currentOrganization?.id,
    currentOrganization?.name ?? '',
  );

  const { isConnected: isGoogleWorkspaceConnected } = useGoogleWorkspaceConnectionStatus({
    organizationId: currentOrganization?.id,
  });

  const { handleExport } = useReportExportDialog(
    currentOrganization?.id,
    currentOrganization?.name ?? '',
  );

  const categoryGroups = useMemo(
    () => getReportsByCategory(reportAudience),
    [reportAudience],
  );

  const counts = {
    equipment: equipmentCount,
    'work-orders': workOrdersCount,
    'work-orders-detailed': workOrdersDetailedCount,
    inventory: inventoryCount,
    scans: scansCount,
    'operator-check-ins': operatorCheckinsCount,
    'quick-forms': quickFormsCount,
    'alternate-groups': alternateGroupsCount,
    kpis: undefined,
  };

  const handleFeaturedExcelExport = useCallback(
    (worksheets: WorksheetKey[]) => {
      bulkExport({
        dateField: 'created_date',
        worksheets,
      });
    },
    [bulkExport],
  );

  const handleCsvExport = useCallback(
    async (reportType: ReportType, columns: string[]) => {
      if (!currentOrganization) return;

      setExportingReportType(reportType);
      saveColumnPreferences(reportType, columns);

      try {
        await handleExport(reportType, filters, columns);
      } catch {
        // The export hook has already updated the progress toast with the error.
      } finally {
        setExportingReportType(null);
      }
    },
    [currentOrganization, handleExport, filters],
  );

  if (!currentOrganization) {
    return <ReportsConsoleState variant="no-organization" />;
  }

  if (teamsLoading || scopedTeamsLoading) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <div className="py-12 text-center text-sm text-muted-foreground">Loading export console…</div>
      </Page>
    );
  }

  if (!canAccessReports) {
    return <ReportsConsoleState variant="access-restricted" />;
  }

  const isScopedConsole = reportAudience === 'scoped';

  /** Responsive grid: single-card sections stay compact; pairs fill two columns. */
  const getSectionGridClass = (cardCount: number) => {
    if (cardCount === 1) return 'grid max-w-xl gap-4 sm:gap-6';
    if (cardCount === 2) return 'grid gap-4 sm:gap-6 sm:grid-cols-2';
    return 'grid gap-4 sm:gap-6 sm:grid-cols-2 lg:grid-cols-3';
  };

  const renderExportModule = (card: (typeof REPORT_CARDS)[number], featured = false) => {
    const query = counts[card.type];
    if (query?.isError) {
      return <LoadError key={card.type} label={`the record count for ${card.title}`} retry={query.refetch} />;
    }
    const count = query?.data ?? 0;
    const isLoading = query?.isLoading ?? false;
    const isFeaturedExcel = featured && card.type === 'work-orders-detailed';
    const isCsv = card.format === 'csv';

    return (
      <ReportExportModule
        key={card.type}
        config={card}
        recordCount={count}
        isLoadingCount={isLoading}
        onCsvExport={isCsv ? (columns) => handleCsvExport(card.type, columns) : undefined}
        onExcelExport={isFeaturedExcel ? handleFeaturedExcelExport : undefined}
        isExporting={isFeaturedExcel ? isBulkExporting : exportingReportType === card.type}
        canExport={canAccessReports && !exportingReportType}
        featured={featured}
      />
    );
  };

  return (
    <Page maxWidth="7xl" padding="responsive">
      <div className="space-y-6">
        <PageHeader
          title="Reports"
          inlineMetaOnMobile
          meta={<span className="text-sm text-muted-foreground">{isScopedConsole ? 'Work Order Exports' : 'Fleet Export Console'}</span>}
          description={
            isScopedConsole
              ? 'Download CSV summaries for work orders on equipment you can view. Private notes and costs are never included.'
              : 'Choose a report and select the fields you want to export.'
          }
        />

        <ReportsStatusStrip
          organizationName={currentOrganization.name}
          canExport={canAccessReports}
          isGoogleWorkspaceConnected={isGoogleWorkspaceConnected}
        />

        {!isScopedConsole && FEATURED_REPORT_CARD && (
          <section aria-labelledby="featured-export-heading">
            <h2
              id="featured-export-heading"
              className="mb-3 text-lg font-semibold"
            >
              Primary Export
            </h2>
            <div className="grid gap-4">
              {renderExportModule(FEATURED_REPORT_CARD, true)}
            </div>
          </section>
        )}

        {categoryGroups.map((group) => (
          <section key={group.category} aria-labelledby={`export-section-${group.category}`}>
            <h2
              id={`export-section-${group.category}`}
              className="mb-3 text-lg font-semibold"
            >
              {group.label}
            </h2>
            <div className={getSectionGridClass(group.cards.length)}>
              {group.cards.map((card) => (
                <div key={card.type} className="h-full min-h-0">
                  {renderExportModule(card)}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Page>
  );
};

export default Reports;
