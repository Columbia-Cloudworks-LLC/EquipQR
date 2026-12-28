import { useSearchParams } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { downloadExportJobResult, getExportJobStatus } from '@/features/reports/utils/exportJobClient';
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
function CompletedExport({ jobId }: { jobId: string }) {
  const [state, setState] = useState<'ready' | 'loading' | 'failed' | 'done'>('ready');
  const download = async () => {
    setState('loading');
    try {
      const job = await getExportJobStatus(jobId);
      if (!job.success || job.jobId !== jobId || job.status !== 'completed') throw new Error('Unavailable');
      await downloadExportJobResult(job, 'EquipQR-report.csv');
      setState('done');
    } catch {
      setState('failed');
    }
  };

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
      <div className="space-y-1">
        <h2 className="font-semibold">Export from notifications</h2>
        <p role="status" className="text-sm text-muted-foreground">
          {state === 'failed' ? 'Could not download the file. Check your connection or create a new export if the file has expired.'
            : state === 'done' ? 'Download started.' : 'Download the requested file without starting a new export.'}
        </p>
      </div>
      <Button disabled={state === 'loading'} onClick={() => void download()}>
        {state === 'loading' ? 'Downloading…' : state === 'failed' ? 'Retry download' : 'Download CSV'}
      </Button>
    </section>
  );
}

const Reports: React.FC = () => {
  const [params] = useSearchParams();
  const jobId = params.get('export');
  const { currentOrganization } = useOrganization();
  const { hasRole } = usePermissions();
  const { teamMemberships, isLoading: teamsLoading } = useTeamMembership();

  const [exportingReportType, setExportingReportType] = useState<ReportType | null>(null);
  const [filters] = useState<ExportFilters>({});
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const invalidRange = Boolean(start && end && start > end);
  const excelFilters = useMemo<WorkOrderExcelFilters>(() => ({
    dateField: 'created_date',
    dateRange: start || end ? {
      from: start ? `${start}T00:00:00Z` : undefined,
      to: end ? `${end}T23:59:59.999999Z` : undefined,
    } : undefined,
  }), [start, end]);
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
  const workOrdersDetailedCount = useWorkOrderExcelCount(invalidRange ? undefined : adminOrgId, excelFilters);

  const { bulkExport, isBulkExporting } = useWorkOrderExcelExport(
    currentOrganization?.id,
    currentOrganization?.name ?? '',
  );

  const workspace = useGoogleWorkspaceConnectionStatus({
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
        ...excelFilters,
        worksheets,
      });
    },
    [bulkExport, excelFilters],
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

        {jobId && canAccessReports && <CompletedExport key={jobId} jobId={jobId} />}

        <ReportsStatusStrip
          organizationName={currentOrganization.name}
          audience={reportAudience}
          workspace={isScopedConsole || currentOrganization.isSupportAccess ? undefined : workspace}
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
              <fieldset className="flex flex-wrap items-end gap-3 text-sm" disabled={isBulkExporting}>
                <legend className="mb-2">Work order creation dates (UTC) · up to 5,000 per workbook</legend>
                <label htmlFor="packet-start">From
                  <Input id="packet-start" type="date" value={start} max={end || undefined} onChange={e => setStart(e.target.value)} />
                </label>
                <label htmlFor="packet-end">Through
                  <Input id="packet-end" type="date" value={end} min={start || undefined} onChange={e => setEnd(e.target.value)} />
                </label>
                {(start || end) && (
                  <Button variant="outline" onClick={() => { setStart(''); setEnd(''); }}>Clear dates</Button>
                )}
              </fieldset>
              {invalidRange
                ? <p role="alert">Choose an end date on or after the start date.</p>
                : renderExportModule(FEATURED_REPORT_CARD, true)}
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
