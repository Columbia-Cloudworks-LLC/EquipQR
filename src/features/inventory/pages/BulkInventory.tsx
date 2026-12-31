import { useLocation } from 'react-router-dom';
import { scopedInventoryRows } from '../utils/inventoryScope';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { LoadError } from '@/components/common/LoadError';
import { BulkSaveErrors } from '@/components/bulk-edit/BulkSaveErrors';
import { useUnsavedChanges } from '@/components/settings/useSettingsDraft';
import React from 'react';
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
import { useInventoryItems } from '@/features/inventory/hooks/useInventory';
import { useIsPartsManager } from '@/features/inventory/hooks/usePartsManagers';
import { useBulkEditInventory } from '@/features/inventory/hooks/useBulkEditInventory';
import { InventoryBulkGrid } from '@/features/inventory/components/InventoryBulkGrid';

const BulkInventory: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const { data: isPartsManager = false } = useIsPartsManager(currentOrganization?.id);
  const { canManageInventory } = usePermissions();
  const canBulkEdit = canManageInventory(isPartsManager);
  const isOnline = useBrowserOnline();
  const isMobile = useIsMobile();

  const [review, setReview] = React.useState(false);
  const location = useLocation();
  const matched = new URLSearchParams(location.search).has('matched');
  const { data: items = [], isLoading, isError, refetch } = useInventoryItems(
    currentOrganization?.id,
    {},
    { staleTime: 0 }
  );

  const inventoryItems = React.useMemo(() => matched
    ? scopedInventoryRows(items, location.state, currentOrganization?.id) : items,
    [matched, items, location.state, currentOrganization?.id]);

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
  } = useBulkEditInventory(inventoryItems, { canCommit: canBulkEdit });

  // Desktop-only surface — redirect mobile to the standard inventory list.
  // Placed after hook calls to keep React's hook ordering stable.
  useUnsavedChanges(dirtyCount > 0 || isPending);
  if (isMobile && !dirtyCount && !isPending) {
    return <Navigate to="/dashboard/inventory" replace />;
  }

  if (!currentOrganization) {
    return (
      <Page maxWidth="full" padding="responsive">
        <PageHeader
          title="Bulk Edit Inventory"
          description="Please select an organization to edit inventory."
          actions={<BulkEditBackButton to="/dashboard/inventory" />}
        />
      </Page>
    );
  }

  if (!canBulkEdit) {
    return (
      <Page maxWidth="full" padding="responsive">
        <PageHeader
          title="Bulk Edit Inventory"
          description="Bulk inventory editing is restricted to administrators and parts managers. Contact an organization administrator if you need access."
          actions={<BulkEditBackButton to="/dashboard/inventory" />}
        />
      </Page>
    );
  }

  if (!isOnline) {
    return (
      <Page maxWidth="full" padding="responsive">
        <PageHeader title="Bulk Edit Inventory" actions={<BulkEditBackButton to="/dashboard/inventory" />} />
        <BulkEditOfflinePanel
          message="Bulk editing requires an internet connection. Use the single-item form to update individual records offline."
          backHref="/dashboard/inventory"
          backLabel="Back to Inventory"
        />
      </Page>
    );
  }

  if (isError) {
    return (
      <Page maxWidth="7xl">
        <PageHeader title="Bulk Edit Inventory" className="mb-4" />
        <LoadError label="inventory" retry={refetch} />
      </Page>
    );
  }

  if (isLoading) {
    return (
      <Page maxWidth="full" padding="responsive">
        <PageHeader title="Bulk Edit Inventory" actions={<BulkEditBackButton to="/dashboard/inventory" />} />
        <div className="space-y-2 animate-pulse">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-11 rounded-md bg-muted" />
          ))}
        </div>
      </Page>
    );
  }

  return (
    <Page maxWidth="full" padding="responsive">
      <div className="space-y-4 pb-4">
        <PageHeader
          title="Bulk Edit Inventory"
          description={`Edit inventory for ${currentOrganization.name}. Single-click to select, double-click to edit.`}
          hideDescriptionOnMobile
          actions={<BulkEditBackButton to="/dashboard/inventory" />}
        />

        <p role="status">{matched ? 'Filtered selection' : 'All locations'} · {inventoryItems.length} {inventoryItems.length === 1 ? 'item' : 'items'}
          {matched && !inventoryItems.length && ' · Return to Inventory and select the items again.'}
        </p>
        <Dialog open={review} onOpenChange={setReview}>
          <DialogContent>
            <DialogTitle>Review {dirtyCount} changed {dirtyCount === 1 ? 'item' : 'items'}</DialogTitle>
            <DialogDescription>Only changes listed below will be submitted. Quantity sets the shelf total.</DialogDescription>
            <div className="max-h-[50vh] space-y-3 overflow-auto">
              {inventoryItems.filter(item => dirtyRows.has(item.id)).map(item =>
                <div key={item.id}><strong>{item.name} · {item.location || 'No bin'}</strong>
                  {Object.entries(dirtyRows.get(item.id) ?? {}).map(([key, next]) =>
                    <p key={key}>{key.replaceAll('_', ' ')} · {String(item[key as keyof typeof item] ?? '—')} → {String(next ?? '—')}</p>)}
                </div>)}
            </div>
            <Button variant="outline" onClick={() => setReview(false)}>Back to editing</Button>
            <Button disabled={!dirtyCount || isPending} onClick={() => {setReview(false); void commit();}}>Confirm changes</Button>
          </DialogContent>
        </Dialog>
        <BulkSaveErrors failures={failures} rows={inventoryItems} />
        <InventoryBulkGrid
          rows={inventoryItems}
          dirtyRows={dirtyRows}
          selectedRowIds={selectedRowIds}
          onSetCellValue={setCellValue}
          onSetCellValueOnRows={setCellValueOnRows}
          onToggleSelected={toggleSelected}
          onSelectAll={selectAll}
          onClearSelection={clearSelection}
        />

        <BulkCommitToolbar
          dirtyCount={dirtyCount}
          selectedCount={selectedCount}
          isPending={isPending}
          onDiscard={clearDirty}
          onCommit={() => setReview(true)}
        />
      </div>
    </Page>
  );
};

export default BulkInventory;
