import { useLocation } from 'react-router-dom';
import { BulkSaveErrors } from '@/components/bulk-edit/BulkSaveErrors';
import { useUnsavedChanges } from '@/components/settings/useSettingsDraft';
import React from 'react';
import { toast } from 'sonner';
import { LoadError } from '@/components/common/LoadError';
import EquipmentPaginationFooter from '@/features/equipment/components/EquipmentPaginationFooter';
import { useSelectedTeam } from '@/hooks/useSelectedTeam';
import {
  Navigate,
  BulkEditOfflinePanel,
  useBrowserOnline,
  BulkEditBackButton,
  Page,
  PageHeader,
  useOrganization,
  usePermissions,
  useIsMobile,
  BulkCommitToolbar,
} from '@/components/bulk-edit/bulkEditPageImports';
import { useEquipmentFiltering } from '@/features/equipment/hooks/useEquipmentFiltering';
import { useBulkEditEquipment } from '@/features/equipment/hooks/useBulkEditEquipment';
import EquipmentLoadingState from '@/features/equipment/components/EquipmentLoadingState';
import { BulkEquipmentGrid } from '../components/BulkEquipmentGrid';

const BulkEquipment: React.FC = () => {
  const { organizationId } = useOrganization();
  const { selectedTeamId } = useSelectedTeam();
  return <EquipmentEditor key={JSON.stringify([organizationId, selectedTeamId])} team={selectedTeamId ?? 'all'} />;
};

function EquipmentEditor({ team }: { team: string }) {
  const { currentOrganization } = useOrganization();
  const { state } = useLocation();
  const listState = state?.organizationId === currentOrganization?.id && state?.filters?.team === team
    ? state : undefined;
  const { canCreateEquipment, canCreateEquipmentForAnyTeam } = usePermissions();
  const isOnline = useBrowserOnline();
  const isMobile = useIsMobile();

  const {
    sortConfig, updateSort, filteredAndSortedEquipment, isLoading, listError, retryList, currentPage,
    pageSize, pageSizeOptions, totalFilteredCount, setCurrentPage, setPageSize, isPlaceholderData,
  } = useEquipmentFiltering(currentOrganization?.id, 'table', team, listState);

  const {
    dirtyRows,
    selectedRowIds,
    dirtyCount,
    failures,
    selectedCount,
    isPending,
    setCellValue,
    setCellValueOnRows,
    clearDirty,
    toggleSelected,
    selectAll,
    clearSelection,
    commit,
  } = useBulkEditEquipment(filteredAndSortedEquipment);

  // Bulk edit is a desktop-only surface (#627 AC#1). Mobile users that hit
  // /dashboard/equipment/bulk directly (deep link, browser back, mistaken
  // dropdown menu nav, etc.) are redirected to the equipment list — bulk is
  // an edit-only surface, so we do NOT pass `?create=true` here (that would
  // auto-open the creation modal via the initializedFromUrl effect in
  // `Equipment.tsx`, which is the wrong intent for someone who landed on the
  // bulk-edit URL). Placed below the hook calls so React sees a stable hook
  // order on every render.
  useUnsavedChanges(dirtyCount > 0 || isPending);
  if (isMobile && !dirtyCount && !isPending) {
    return <Navigate to="/dashboard/equipment" replace />;
  }

  if (!currentOrganization) {
    return (
      <Page maxWidth="full" padding="responsive">
        <PageHeader
          title="Bulk Edit Equipment"
          description="Please select an organization to edit equipment."
          actions={<BulkEditBackButton to="/dashboard/equipment" />}
        />
      </Page>
    );
  }

  // Gate by the same matrix as the "Add Equipment" affordance on
  // `/dashboard/equipment` (issue #650): owners/admins org-wide, plus team
  // managers/technicians who can create equipment for at least one of their
  // teams. Per-row edit writes are still RLS-gated through the same
  // `equipment.update` path used by the single-item form, so opening the
  // grid does not bypass row-level permissions.
  if (!canCreateEquipment() && !canCreateEquipmentForAnyTeam()) {
    return (
      <Page maxWidth="full" padding="responsive">
        <PageHeader
          title="Bulk Edit Equipment"
          description="Bulk equipment editing is restricted to roles that can create equipment. Contact an organization administrator or a team manager if you need access."
          actions={<BulkEditBackButton to="/dashboard/equipment" />}
        />
      </Page>
    );
  }

  if (!isOnline) {
    return (
      <Page maxWidth="full" padding="responsive">
        <PageHeader
          title="Bulk Edit Equipment"
          actions={<BulkEditBackButton to="/dashboard/equipment" />}
        />
        <BulkEditOfflinePanel
          message="Bulk editing requires an internet connection. Use the single-item form to queue offline edits."
          backHref="/dashboard/equipment"
          backLabel="Back to Equipment"
        />
      </Page>
    );
  }

  if (listError) {
    return (
      <Page maxWidth="full">
        <PageHeader title="Bulk Edit Equipment" className="mb-4" actions={<BulkEditBackButton to="/dashboard/equipment" />} />
        <LoadError label="equipment" retry={retryList} />
      </Page>
    );
  }

  if (isLoading || isPlaceholderData) {
    return (
      <Page maxWidth="full" padding="responsive">
        <EquipmentLoadingState />
      </Page>
    );
  }

  return (
    <Page maxWidth="full" padding="responsive">
      <div className="space-y-4 pb-4">
        <PageHeader
          title="Bulk Edit Equipment"
          description={`Edit equipment for ${currentOrganization.name}. ${listState ? 'Equipment list filters applied. ' : ''}Click to select, double-click to edit.`}
          hideDescriptionOnMobile
          actions={<BulkEditBackButton to="/dashboard/equipment" />}
        />

        <BulkSaveErrors failures={failures} rows={filteredAndSortedEquipment} />
        <BulkEquipmentGrid
          sort={sortConfig}
          onSort={(field, direction) => {
            if (dirtyCount || isPending) {
              toast.info('Save or discard your edits before sorting.');
              return;
            }
            clearSelection();
            updateSort(field, direction);
          }}
          rows={filteredAndSortedEquipment}
          dirtyRows={dirtyRows}
          selectedRowIds={selectedRowIds}
          onSetCellValue={setCellValue}
          onSetCellValueOnRows={setCellValueOnRows}
          onToggleSelected={toggleSelected}
          onSelectAll={selectAll}
          onClearSelection={clearSelection}
        />

        {totalFilteredCount > pageSize && (dirtyCount || isPending ? (
          <p role="status" className="text-sm text-muted-foreground">Save or discard your edits before changing pages.</p>
        ) : (
          <EquipmentPaginationFooter
            totalItems={totalFilteredCount}
            page={currentPage}
            pageSize={pageSize}
            pageSizeOptions={pageSizeOptions}
            itemLabel="machine"
            onPageChange={page => { clearSelection(); setCurrentPage(page); }}
            onPageSizeChange={size => { clearSelection(); setPageSize(size); setCurrentPage(1); }}
          />
        ))}
        <BulkCommitToolbar
          dirtyCount={dirtyCount}
          selectedCount={selectedCount}
          isPending={isPending}
          onDiscard={clearDirty}
          onCommit={() => {
            void commit();
          }}
        />
      </div>
    </Page>
  );
}

export default BulkEquipment;
