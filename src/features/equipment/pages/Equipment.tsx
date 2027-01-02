import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, ChevronDown, Plus } from 'lucide-react';
import type { EquipmentViewMode } from '@/features/equipment/components/EquipmentCard';
import { useOrganization } from '@/contexts/OrganizationContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useEquipmentFiltering } from '@/features/equipment/hooks/useEquipmentFiltering';
import { useIsMobile } from '@/hooks/use-mobile';
import { useSelectedTeam } from '@/hooks/useSelectedTeam';
import { UNASSIGNED_TEAM_ID } from '@/contexts/selected-team-context';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { EquipmentRecord } from '@/features/equipment/types/equipment';
import Page from '@/components/layout/Page';
import PageHeader from '@/components/layout/PageHeader';

import EquipmentForm from '@/features/equipment/components/EquipmentForm';
import QRCodeDisplay from '@/features/equipment/components/QRCodeDisplay';
import { EquipmentFilters } from '@/features/equipment/components/EquipmentFilters';
import EquipmentGrid from '@/features/equipment/components/EquipmentGrid';
import EquipmentLoadingState from '@/features/equipment/components/EquipmentLoadingState';
// `ImportCsvWizard` statically imports `papaparse` (~45 KB gzipped). Most
// users on this page never open the importer, so lazy-load it to keep the
// list page slim on Slow 4G.
const ManualLibrary = lazy(() => import('@/features/equipment/manuals/ManualLibrary'));
const ImportCsvWizard = lazy(() => import('@/features/equipment/components/ImportCsvWizard'));
import EquipmentColumnPicker from '@/features/equipment/components/EquipmentColumnPicker';
import EquipmentPaginationFooter from '@/features/equipment/components/EquipmentPaginationFooter';
import { EQUIPMENT_TABLE_COLUMN_META } from '@/features/equipment/components/equipmentTableColumns';
import { useEquipmentTableColumns } from '@/features/equipment/hooks/useEquipmentTableColumns';
import { useOfflineMergedEquipment } from '@/features/equipment/hooks/useOfflineMergedEquipment';
import { useOrgEquipmentPMStatuses } from '@/features/equipment/hooks/useEquipmentPMStatus';
import { EquipmentListTransitionRoot } from '@/features/equipment/transitions/EquipmentListTransitionRoot';
import { useWhenPreferenceStorageAllowed } from '@/contexts/CookieConsentContext';
import { getPreferenceLocalStorage, setPreferenceLocalStorage } from '@/lib/cookieConsent';

function readEquipmentViewMode(isMobile: boolean): EquipmentViewMode {
  const stored = getPreferenceLocalStorage('equipqr:equipment-view-mode');
  let initial: EquipmentViewMode;
  switch (stored) {
    case 'table':
      initial = 'table';
      break;
    case 'list':
      initial = 'grid';
      break;
    default:
      initial = 'grid';
  }
  if (initial === 'table' && isMobile) {
    return 'grid';
  }
  return initial;
}

const Equipment = () => {
  const { currentOrganization } = useOrganization();
  const { canCreateEquipment, canCreateEquipmentForAnyTeam, hasRole } = usePermissions();
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const initializedFromUrl = useRef(false);
  const { selectedTeamId, setSelectedTeamId } = useSelectedTeam();

  const [showForm, setShowForm] = useState<boolean>(false);
  const [editingEquipment, setEditingEquipment] = useState<EquipmentRecord | null>(null);
  const [showQRCode, setShowQRCode] = useState<string | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [showImportCsv, setShowImportCsv] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<EquipmentViewMode>(() => readEquipmentViewMode(isMobile));
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;

  const rehydrateOrFlushViewMode = useCallback(() => {
    const stored = getPreferenceLocalStorage('equipqr:equipment-view-mode');
    if (stored) {
      setViewMode(readEquipmentViewMode(isMobile));
      return;
    }
    setPreferenceLocalStorage('equipqr:equipment-view-mode', viewModeRef.current);
  }, [isMobile]);
  useWhenPreferenceStorageAllowed(rehydrateOrFlushViewMode);

  const {
    filters,
    sortConfig,
    paginatedEquipment,
    isPlaceholderData,
    listError,
    retryList,
    serverFilters,
    filterOptions,
    isLoading,
    hasActiveFilters,
    activeQuickFilter,
    equipment,
    currentPage,
    pageSize,
    pageSizeOptions,
    totalFilteredCount,
    updateFilter,
    updateSort,
    clearFilters,
    applyQuickFilter,
    setCurrentPage,
    setPageSize,
  } = useEquipmentFiltering(currentOrganization?.id, viewMode, selectedTeamId ?? 'all');

  // Merge server equipment with pending offline queue items
  const mergedEquipment = useOfflineMergedEquipment(
    listError ? [] : paginatedEquipment, currentOrganization?.id, serverFilters, currentPage,
  );
  const qrEquipment = equipment.find(eq => eq.id === showQRCode);
  const pendingCount = mergedEquipment.filter(row => row._isPendingSync).length;

  // Per-org column visibility for the dense table view (issue #633).
  const {
    visibleColumns,
    toggleColumn,
    resetToDefaults: resetColumnVisibility,
    hasOverrides: hasColumnOverrides,
  } = useEquipmentTableColumns(currentOrganization?.id);

  // PM interval status for all equipment (gated by feature flag internally)
  const { data: pmStatusList } = useOrgEquipmentPMStatuses(currentOrganization?.id);
  const pmStatuses = React.useMemo(() => {
    if (!pmStatusList) return undefined;
    const map = new Map<string, (typeof pmStatusList)[number]>();
    for (const s of pmStatusList) map.set(s.equipment_id, s);
    return map;
  }, [pmStatusList]);

  useEffect(() => {
    if (isMobile && viewMode === 'table') {
      setViewMode('grid');
    }
  }, [isMobile, viewMode]);

  const handleViewModeChange = useCallback((mode: EquipmentViewMode) => {
    setViewMode(mode);
    setPreferenceLocalStorage('equipqr:equipment-view-mode', mode);
  }, []);

  // Apply URL parameter filters on initial load.
  // The `team` parameter writes to the GLOBAL `useSelectedTeam` selection (not
  // the page-local filter) — the page is now driven by the TopBar selection,
  // so a deep link like `/dashboard/equipment?team=<uuid>` updates the global
  // scope and the sync effect below mirrors it onto the page filter.
  useEffect(() => {
    if (initializedFromUrl.current) return;
    let didApply = false;
    const team = searchParams.get('team');
    const status = searchParams.get('status');
    const search = searchParams.get('search')?.trim();
    if (search) {
      updateFilter('search', search);
      didApply = true;
    }
    if (team) {
      // 'all' in a deep link means "clear the team filter" (global scope = null).
      // 'unassigned' is already the UNASSIGNED_TEAM_ID sentinel value.
      // Any other value is treated as a team UUID.
      setSelectedTeamId(team === 'all' ? null : team);
      didApply = true;
    }
    if (status) {
      const normalizedStatus =
        status === 'out_of_service'
          ? 'out_of_service'
          : ['active', 'maintenance', 'inactive', 'archived'].includes(status)
            ? status
            : null;
      if (normalizedStatus) {
        updateFilter('status', normalizedStatus);
        didApply = true;
      }
    }
    if (didApply) {
      initializedFromUrl.current = true;
    }
  }, [searchParams, updateFilter, setSelectedTeamId]);

  // A create link is a one-time action. Back and reload should show the list.
  useEffect(() => {
    if (searchParams.get('create') !== 'true') return;
    setShowForm(true);
    const next = new URLSearchParams(searchParams);
    next.delete('create');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // Mirror the global TopBar team selection onto the page-local filter.
  // `null` (= "All teams") and `UNASSIGNED_TEAM_ID` are translated to the
  // sentinel values `useEquipmentFiltering` already understands.
  useEffect(() => {
    const value =
      selectedTeamId === null
        ? 'all'
        : selectedTeamId === UNASSIGNED_TEAM_ID
          ? 'unassigned'
          : selectedTeamId;
    updateFilter('team', value);
  }, [selectedTeamId, updateFilter]);

  // Show "Add Equipment" / "Bulk Edit" when the user can create org-wide
  // OR for at least one team they belong to. Owners/admins clear via
  // canCreateEquipment(); team managers/technicians clear via the per-team
  // gate exposed by canCreateEquipmentForAnyTeam().
  const canCreate = canCreateEquipment() || canCreateEquipmentForAnyTeam();
  const canImport = hasRole(['owner', 'admin']);
  const canExport = hasRole(['owner', 'admin', 'member']);

  if (!currentOrganization) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <PageHeader 
          title="Equipment" 
          description="Please select an organization to view equipment." 
        />
      </Page>
    );
  }

  if (isLoading) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <EquipmentLoadingState />
      </Page>
    );
  }

  const handleAddEquipment = () => {
    setEditingEquipment(null);
    setShowForm(true);
  };

  const handleCloseForm = () => {
    setShowForm(false);
    setEditingEquipment(null);
  };

  const handleEquipmentCreated = (equipmentId: string) => {
    setSelectedTeamId(null);
    navigate(`/dashboard/equipment/${equipmentId}`);
  };

  return (
    <Page maxWidth="7xl" padding="responsive">
      <EquipmentListTransitionRoot
        className="space-y-4"
      >
        {libraryOpen && canImport && <Suspense fallback={<p role="status">Opening manual library…</p>}>
          <ManualLibrary key={currentOrganization.id} org={currentOrganization.id} onClose={() => setLibraryOpen(false)} />
        </Suspense>}
        <div data-equipment-list-chrome="">
          <PageHeader 
            title="Equipment" 
            description={`Manage equipment for ${currentOrganization.name}`}
            inlineActions
            hideDescriptionOnMobile
            actions={
              <>
              {canImport && <Button variant="outline" onClick={() => setLibraryOpen(true)} aria-label="Manual library">
                <BookOpen /><span className="hidden sm:inline">Manual library</span>
              </Button>}
              {canCreate && (mergedEquipment.length > 0 || hasActiveFilters) && (isMobile ? (
                <Button data-equipment-list-chrome="" onClick={handleAddEquipment} aria-label="Add equipment">
                  <Plus aria-hidden /> Add equipment
                </Button>
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button>
                      <Plus className="h-4 w-4 mr-2" />
                      Add Equipment
                      <ChevronDown className="ml-1 h-4 w-4" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={handleAddEquipment}>
                      Add Single Equipment
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => navigate('/dashboard/equipment/bulk', {
                      state: { organizationId: currentOrganization.id, filters, sortConfig },
                    })}>
                      Bulk Edit (Grid)
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ))}
              </>
            }
          />
        </div>

      <div data-equipment-list-chrome="">
        <EquipmentFilters
          filters={filters}
          sortConfig={sortConfig}
          onFilterChange={updateFilter}
          onClearFilters={clearFilters}
          onQuickFilter={applyQuickFilter}
          onSortChange={updateSort}
          filterOptions={filterOptions}
          hasActiveFilters={hasActiveFilters}
          activeQuickFilter={activeQuickFilter}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          canImport={canImport}
          canExport={canExport}
          onImportCsv={() => setShowImportCsv(true)}
          exportFilters={serverFilters}
          columnPicker={
            viewMode === 'table' ? (
              <EquipmentColumnPicker
                allColumns={EQUIPMENT_TABLE_COLUMN_META}
                visibleColumns={visibleColumns}
                onToggle={toggleColumn}
                onReset={resetColumnVisibility}
                hasOverrides={hasColumnOverrides}
              />
            ) : undefined
          }
        />
      </div>

      <div className="space-y-4">
        {filters.status === 'archived' && (
          <p className="text-sm text-muted-foreground">Released archive · Select a machine to see the history your shop kept when it released the tag.</p>
        )}
        {pendingCount > 0 && (
          <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">
            {pendingCount} {pendingCount === 1 ? 'machine is' : 'machines are'} waiting to sync. These appear first and are counted separately.
          </p>
        )}
        {listError && (
          <div role="alert" className="space-y-3 rounded-lg border p-5">
            <p>Equipment couldn’t load. Check your connection and try again.</p>
            <Button variant="outline" onClick={() => void retryList()}>Retry loading equipment</Button>
          </div>
        )}
        {isPlaceholderData && !listError && (
          <p role="status" className="p-5 text-center text-muted-foreground">Updating equipment…</p>
        )}
        {!isPlaceholderData && (!listError || pendingCount > 0) && (
        <EquipmentGrid
          hasLocalFilters={filters.status !== 'all' || filters.manufacturer !== 'all' || filters.location !== 'all' ||
            Boolean(filters.maintenanceDateFrom || filters.maintenanceDateTo || filters.installationDateFrom ||
              filters.installationDateTo || filters.warrantyExpiring)}
          teamScoped={filters.team !== 'all'}
          equipment={filters.status === 'archived' ? paginatedEquipment : mergedEquipment}
          searchQuery={filters.search}
          statusFilter={filters.status}
          organizationName={currentOrganization.name}
          canCreate={canCreate}
          onShowQRCode={setShowQRCode}
          onAddEquipment={handleAddEquipment}
          onClearFilters={clearFilters}
          viewMode={viewMode}
          pmStatuses={pmStatuses}
          sortConfig={sortConfig}
          onSortChange={updateSort}
          visibleColumns={visibleColumns}
        />
        )}

        <div data-equipment-list-chrome="">
          <EquipmentPaginationFooter
            totalItems={listError || isPlaceholderData ? 0 : totalFilteredCount}
            page={currentPage}
            pageSize={pageSize}
            pageSizeOptions={pageSizeOptions}
            itemLabel={pendingCount ? "saved result" : "result"}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      </div>

      {/* Equipment Form Modal */}
      <EquipmentForm 
        open={showForm && canCreate}
        onClose={handleCloseForm}
        equipment={editingEquipment ?? undefined}
        onCreated={editingEquipment ? undefined : handleEquipmentCreated}
      />

      {/* QR Code Modal */}
      <QRCodeDisplay
        equipmentId={showQRCode || ''}
        open={!!showQRCode}
        onClose={() => setShowQRCode(null)}
        equipmentName={qrEquipment?.name}
        serialNumber={qrEquipment?.serial_number}
        organizationId={currentOrganization?.id}
      />

      {/* CSV Import Wizard — lazy-loaded so papaparse (~45 KB gzipped)
          only ships when the user actually opens the importer. */}
      {showImportCsv && (
        <Suspense fallback={null}>
          <ImportCsvWizard
            open={showImportCsv}
            onClose={() => setShowImportCsv(false)}
            organizationId={currentOrganization.id}
            organizationName={currentOrganization.name}
          />
        </Suspense>
      )}

      </EquipmentListTransitionRoot>
    </Page>
  );
};

export default Equipment;
