import { loadPickSources } from '../receiving/SourcePicker';
import { ReceiptMatches, useReceiptMatches } from '../receiving/ReceiptMatches';
import { loadInventoryScope } from '../utils/inventoryScope';
import { DEVICE_NAVIGATION_ENABLED } from '@/lib/flags';
import { LoadError } from '@/components/common/LoadError';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Layers, Package, Plus, Search } from 'lucide-react';
import { useOrganization } from '@/contexts/OrganizationContext';
import {
  useAdjustInventoryQuantity,
  useInventoryItems,
  useInventoryListMetadata,
  useRecentlyAdjustedInventoryItemIds,
} from '@/features/inventory/hooks/useInventory';
import { useInventoryGroupMembershipCounts } from '@/features/inventory/hooks/useAlternateGroups';
import { useIsPartsManager } from '@/features/inventory/hooks/usePartsManagers';
import { useInventoryTablePreferences } from '@/features/inventory/hooks/useInventoryTablePreferences';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import Page from '@/components/layout/Page';
import PageHeader from '@/components/layout/PageHeader';
import type {
  InventoryItem,
  InventoryFilters,
  InventoryListMetadata,
  InventoryQuickFilterKey,
  InventorySavedView,
  InventorySortField,
} from '@/features/inventory/types/inventory';
import { useIsMobile } from '@/hooks/use-mobile';
import { InventoryListPageActions } from '@/features/inventory/components/InventoryListPageActions';
import { InventoryPartsAccessFooterButton } from '@/features/inventory/components/InventoryPartsAccessFooterButton';
import { InventoryListFilterToolbar } from '@/features/inventory/components/InventoryListFilterToolbar';
import { InventoryListDesktopTable } from '@/features/inventory/components/InventoryListDesktopTable';
import { InventoryListMobileList } from '@/features/inventory/components/InventoryListMobileList';
import { InventoryListDialogs } from '@/features/inventory/components/InventoryListDialogs';
import { InventoryColumnManager } from '@/features/inventory/components/InventoryColumnManager';
import { InventorySavedViewsMenu } from '@/features/inventory/components/InventorySavedViewsMenu';
import { InventoryHealthSummary } from '@/features/inventory/components/InventoryHealthSummary';
import { InventoryQuickFilterChips } from '@/features/inventory/components/InventoryQuickFilterChips';
import type { InventoryTableColumnKey } from '@/features/inventory/components/inventoryTableColumns';
import {
  QUICK_FILTER_LABELS,
  applyQuickFilters,
  countQuickFilterMatches,
} from '@/features/inventory/utils/inventoryQuickFilters';
import {
  buildInventoryTableRowViewModel,
  isClientSideSortField,
  sortInventoryViewModels,
} from '@/features/inventory/utils/inventoryListViewModel';
import { useAppToast } from '@/hooks/useAppToast';
import ListPaginationFooter from '@/components/common/ListPaginationFooter';
import {
  clampListPage,
  paginateListItems,
} from '@/utils/listPagination';
import {
  DEFAULT_INVENTORY_DESKTOP_PAGE_SIZE,
  DEFAULT_INVENTORY_MOBILE_PAGE_SIZE,
  INVENTORY_DESKTOP_PAGE_SIZE_OPTIONS,
  INVENTORY_MOBILE_PAGE_SIZE_OPTIONS,
} from '@/features/inventory/utils/inventoryListPagination';

const EMPTY_METADATA: InventoryListMetadata = {
  uniqueLocations: [],
  totalCount: 0,
  negativeStockCount: 0,
  outOfStockCount: 0,
  lowStockCount: 0,
  healthyCount: 0,
  missingLocationCount: 0,
  missingUnitCostCount: 0,
  missingSkuCount: 0,
  estimatedInventoryValue: 0,
};

const pageTitle = DEVICE_NAVIGATION_ENABLED ? 'Parts' : 'Inventory';

const InventoryList = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { currentOrganization } = useOrganization();
  const { data: isPartsManager = false } = useIsPartsManager(currentOrganization?.id);
  const { canManageInventory, canManagePartsManagers } = usePermissions();
  const isMobile = useIsMobile();
  const { toast } = useAppToast();

  const [loadingScope, setLoadingScope] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [showManagersSheet, setShowManagersSheet] = useState(false);
  const [showQRCode, setShowQRCode] = useState(false);
  const [selectedQRCodeItem, setSelectedQRCodeItem] = useState<InventoryItem | null>(null);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [filters, setFilters] = useState<InventoryFilters>({
    search: searchParams.get('q') || '',
    ...(searchParams.get('bin') ? { location: searchParams.get('bin') ?? undefined } : {}),
    lowStockOnly: searchParams.get('low') === '1',
    sortBy: 'name',
    sortOrder: 'asc',
  });
  const [quickFilters, setQuickFilters] = useState<InventoryQuickFilterKey[]>(() =>
    searchParams.getAll('filter').filter((key): key is InventoryQuickFilterKey => Object.hasOwn(QUICK_FILTER_LABELS, key)));
  const initialPage = Math.max(1, Math.min(100000, Number.parseInt(searchParams.get('page') || '1', 10) || 1));
  const [desktopPage, setDesktopPage] = useState(initialPage);
  const [mobilePage, setMobilePage] = useState(initialPage);
  const [desktopPageSize, setDesktopPageSize] = useState(DEFAULT_INVENTORY_DESKTOP_PAGE_SIZE);
  const [mobilePageSize, setMobilePageSize] = useState(DEFAULT_INVENTORY_MOBILE_PAGE_SIZE);

  const tablePrefs = useInventoryTablePreferences(currentOrganization?.id);
  const adjustMutation = useAdjustInventoryQuantity();

  const canCreate = canManageInventory(isPartsManager);
  const receiptHits = useReceiptMatches(canCreate ? currentOrganization?.id : undefined, filters.search ?? '', undefined, true);
  const hasReceiptMatches = canCreate && !!receiptHits.data?.length;
  const initializedFromUrl = useRef(false);

  useEffect(() => {
    if (initializedFromUrl.current) return;
    if (canCreate && searchParams.get('create') === 'true') {
      setShowForm(true);
      initializedFromUrl.current = true;
    }
  }, [searchParams, canCreate]);

  const lastFilters = useRef({ filters, quickFilters });
  useEffect(() => {
    if (filters === lastFilters.current.filters && quickFilters === lastFilters.current.quickFilters) return;
    lastFilters.current = { filters, quickFilters };
    setDesktopPage(1);
    setMobilePage(1);
  }, [filters, quickFilters]);

  const { data: items = [], window: resultPage, isPlaceholderData, isPending: isInventoryPending, isError, refetch } = useInventoryItems(
    currentOrganization?.id, filters, { page: {
      index: isMobile ? mobilePage : desktopPage, size: isMobile ? mobilePageSize : desktopPageSize, quick: quickFilters,
    } },
  );
  const localOrg = !resultPage && !isInventoryPending ? currentOrganization?.id : undefined;
  const { data: localGroups } = useInventoryGroupMembershipCounts(localOrg);
  const { data: localDates } = useRecentlyAdjustedInventoryItemIds(localOrg);
  const groupMembershipCounts = useMemo(() => resultPage
    ? Object.fromEntries(resultPage.rows.map(item => [item.id, item.groups]))
    : localGroups ?? {}, [resultPage, localGroups]);
  const recentAdjustments = useMemo(() => resultPage
    ? Object.fromEntries(resultPage.rows.flatMap(item => item.adjusted ? [[item.id, item.adjusted]] : []))
    : localDates ?? {}, [resultPage, localDates]);

  const { data: inventoryListMetadata, isError: metadataFailed, refetch: retryMetadata } = useInventoryListMetadata(
    currentOrganization?.id,
  );

  const metadata = inventoryListMetadata ?? EMPTY_METADATA;
  const uniqueLocations = metadata.uniqueLocations;
  const recentlyAdjustedIds = useMemo(
    () => new Set(Object.keys(recentAdjustments)),
    [recentAdjustments],
  );

  const viewModels = useMemo(() => {
    const rows = items.map((item) =>
      buildInventoryTableRowViewModel(item, groupMembershipCounts, recentAdjustments),
    );
    if (resultPage) return rows;
    const filtered = applyQuickFilters(rows, quickFilters, recentlyAdjustedIds);
    const sortBy = filters.sortBy ?? 'name';
    const sortOrder = filters.sortOrder ?? 'asc';
    if (isClientSideSortField(sortBy)) {
      return sortInventoryViewModels(filtered, sortBy, sortOrder);
    }
    return filtered;
  }, [
    items, resultPage,
    groupMembershipCounts,
    recentAdjustments,
    quickFilters,
    recentlyAdjustedIds,
    filters.sortBy,
    filters.sortOrder,
  ]);

  const total = resultPage?.total ?? viewModels.length;
  const safeDesktopPage = clampListPage(desktopPage, total, desktopPageSize);
  const safeMobilePage = clampListPage(mobilePage, total, mobilePageSize);
  useEffect(() => {
    if (!resultPage) return;
    if (isMobile) setMobilePage(safeMobilePage);
    else setDesktopPage(safeDesktopPage);
  }, [resultPage, safeDesktopPage, safeMobilePage, isMobile]);
  const paginatedDesktopRows = resultPage ? viewModels : paginateListItems(viewModels, safeDesktopPage, desktopPageSize);
  const paginatedMobileItems = (resultPage ? viewModels : paginateListItems(viewModels, safeMobilePage, mobilePageSize))
    .map(row => row.item);

  const quickFilterCounts = useMemo(() => {
    if (resultPage) return resultPage.counts;
    const counts: Partial<Record<InventoryQuickFilterKey, number>> = {};
    const keys: InventoryQuickFilterKey[] = [
      'low-stock',
      'out-of-stock',
      'negative-stock',
      'reorder-needed',
      'has-alternates',
      'missing-data',
      'recently-adjusted',
    ];
    for (const key of keys) {
      counts[key] = countQuickFilterMatches(
        items,
        groupMembershipCounts,
        key,
        recentlyAdjustedIds,
      );
    }
    return counts;
  }, [items, resultPage, groupMembershipCounts, recentlyAdjustedIds]);

  const activeFilterCount = useMemo(() => {
    let n = quickFilters.length;
    if (filters.search?.trim()) n += 1;
    if (filters.lowStockOnly) n += 1;
    if (filters.location) n += 1;
    return n;
  }, [filters.search, filters.lowStockOnly, filters.location, quickFilters.length]);


  const handleAddItem = () => {
    setEditingItem(null);
    setShowForm(true);
  };

  const handleViewItem = (itemId: string, adjust?: 'found' | 'pick') => {
    const query = new URLSearchParams();
    if (filters.search?.trim()) query.set('q', filters.search);
    if (filters.location) query.set('bin', filters.location);
    if (filters.lowStockOnly) query.set('low', '1');
    quickFilters.forEach(key => query.append('filter', key));
    const page = isMobile ? mobilePage : desktopPage;
    if (page > 1) query.set('page', String(page));
    const detail = new URLSearchParams();
    if (query.size) {
      setSearchParams(query, { replace: true });
      detail.set('results', query.toString());
    }
    if (adjust) detail.set('adjust', adjust);
    navigate('/dashboard/inventory/' + itemId + (detail.size ? '?' + detail.toString() : ''));
  };

  const handleCloseForm = () => {
    setShowForm(false);
    setEditingItem(null);
  };

  const handleEditItem = (item: InventoryItem) => {
    setEditingItem(item);
    setShowForm(true);
  };

  const handleShowQRCode = (item: InventoryItem) => {
    setSelectedQRCodeItem(item);
    setShowQRCode(true);
  };

  const handleSortChange = (sortBy: InventorySortField) => {
    setFilters((prev) => ({
      ...prev,
      sortBy,
      sortOrder: prev.sortBy === sortBy && prev.sortOrder === 'asc' ? 'desc' : 'asc',
    }));
  };

  const handleQuickAdjust = async (itemId: string, delta: 1 | -1) => {
    if (!currentOrganization) return;
    // An empty shelf may still be receipt-tracked. Check the unit even
    // when the last lot has been exhausted.
    try {
      const item = items.find(i => i.id === itemId);
      const hasBins = Object.keys(item?.shopBins ?? {}).length > 0;
      if (hasBins || (navigator.onLine && (await loadPickSources(currentOrganization.id, itemId)).unit)) {
        handleViewItem(itemId, delta > 0 ? 'found' : 'pick');
        return;
      }
    } catch {
      toast({ title: 'Could not check stock sources', description: 'Refresh the part and try again.', variant: 'error' });
      return;
    }
    adjustMutation.mutate({
      organizationId: currentOrganization.id,
      adjustment: {
        itemId,
        delta,
        reason: delta > 0 ? 'Quick add from inventory list' : 'Quick take from inventory list',
      },
    });
  };

  const handleManageAlternateGroups = (itemId: string) => {
    navigate(`/dashboard/inventory/${itemId}?alternateAction=add`);
  };

  const handleToggleQuickFilter = (filter: InventoryQuickFilterKey) => {
    setQuickFilters((prev) =>
      prev.includes(filter) ? prev.filter((f) => f !== filter) : [...prev, filter],
    );
  };

  const handleMoveColumn = (key: InventoryTableColumnKey, direction: 'up' | 'down') => {
    const order = [...tablePrefs.columnOrder];
    const index = order.indexOf(key);
    if (index < 0) return;
    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= order.length) return;
    [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
    tablePrefs.setColumnOrder(order);
  };

  const handleAddColumn = (key: InventoryTableColumnKey) => {
    tablePrefs.setColumnVisibility({
      ...tablePrefs.columnVisibility,
      [key]: true,
    });
  };

  const handleRemoveColumn = (key: InventoryTableColumnKey) => {
    tablePrefs.toggleColumn(key);
  };

  const handleApplyView = (view: InventorySavedView) => {
    tablePrefs.applyView(view);
    setFilters(view.filters);
    setQuickFilters(view.quickFilters);
  };

  const handleSaveCurrentView = (name: string) => {
    if (!currentOrganization) return;
    tablePrefs.saveView({
      name,
      filters,
      quickFilters,
      columnVisibility: tablePrefs.columnVisibility,
      columnOrder: tablePrefs.columnOrder,
      columnSizing: tablePrefs.columnSizing,
      density: tablePrefs.density,
    });
    toast({
      title: 'View saved',
      description: `"${name}" is now available in Saved views.`,
    });
  };

  const canManage = canManagePartsManagers();
  const chipProps = {
    activeQuickFilters: quickFilters,
    counts: quickFilterCounts,
    onToggle: handleToggleQuickFilter,
    onClear: () => setQuickFilters([]),
  };

  const clearFilters = () => {
    setFilters(prev => ({ ...prev, search: '', lowStockOnly: false, location: undefined }));
    setQuickFilters([]);
  };
  const hasFilters = !!filters.lowStockOnly || !!filters.location || quickFilters.length > 0;
  const hasActiveFilters = !!filters.search?.trim() || hasFilters;

  const emptyCatalog = total === 0 && !hasActiveFilters && !hasReceiptMatches && !isPlaceholderData && !metadataFailed && !metadata.totalCount;

  if (!currentOrganization) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <PageHeader
          title={pageTitle}
          description="Please select an organization to view inventory."
        />
      </Page>
    );
  }

  if (isError) {
    return (
      <Page maxWidth="7xl">
        <PageHeader title={pageTitle} className="mb-4" />
        <LoadError label="inventory" retry={refetch} />
      </Page>
    );
  }

  if (isInventoryPending && items.length === 0) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <PageHeader title={pageTitle} />
        <div className="space-y-4">
          {[...Array(5)].map((_, i) => (
            <Card key={i} className="animate-pulse">
              <CardContent className="px-4 py-3.5">
                <div className="mb-2 h-4 w-3/4 rounded bg-muted" />
                <div className="flex items-end justify-between gap-3">
                  <div className="h-3 w-1/2 rounded bg-muted" />
                  <div className="h-8 w-20 rounded bg-muted" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </Page>
    );
  }

  const loadMatches = async () => {
    if (isPlaceholderData) throw new Error('Waiting for filters');
    if (!resultPage) return viewModels.map(row => row.item);
    return loadInventoryScope(currentOrganization.id, filters, quickFilters, total);
  };

  async function openBulk() {
    if (loadingScope || isPlaceholderData || !currentOrganization) return;
    if (!hasActiveFilters) {
      navigate('/dashboard/inventory/bulk');
      return;
    }
    setLoadingScope(true);
    try {
      const matches = await loadMatches();
      navigate('/dashboard/inventory/bulk?matched=1', {
        state: { org: currentOrganization.id, ids: matches.map(item => item.id) },
      });
    } catch {
      toast({ title: 'Could not verify the selection. Refresh and retry.' });
    } finally { setLoadingScope(false); }
  }

  const desktopToolbarControls = (
    <div className="flex items-center gap-2">
      <InventorySavedViewsMenu
        savedViews={tablePrefs.savedViews}
        activeViewId={tablePrefs.activeViewId}
        onApplyView={handleApplyView}
        onSaveCurrentView={handleSaveCurrentView}
        onDeleteView={tablePrefs.deleteView}
      />
      <InventoryColumnManager
        columnVisibility={tablePrefs.columnVisibility}
        columnOrder={tablePrefs.columnOrder}
        hasOverrides={tablePrefs.hasTableOverrides}
        onMoveColumn={handleMoveColumn}
        onAddColumn={handleAddColumn}
        onRemoveColumn={handleRemoveColumn}
        onResetColumns={tablePrefs.resetColumnVisibility}
        onResetWidths={tablePrefs.resetColumnWidths}
        onResetAll={tablePrefs.resetTablePreferences}
      />
    </div>
  );

  return (
    <Page maxWidth="7xl" padding="responsive">
      <div className="space-y-4">
        <PageHeader
          title={pageTitle}
          inlineActions
          hideDescriptionOnMobile
          description={`Manage inventory items for ${currentOrganization.name}`}
          actions={!emptyCatalog && (
            <InventoryListPageActions
              canCreate={canCreate && (hasActiveFilters || viewModels.length > 0 || hasReceiptMatches)}
              canManage={canManage}
              onOpenManagersSheet={() => setShowManagersSheet(true)}
              onAddItem={handleAddItem}
              onNavigateBulk={() => void openBulk()}
            />
          )}
        />

        {!DEVICE_NAVIGATION_ENABLED && (
          <nav className="flex flex-wrap items-center gap-2" aria-label="Parts tools">
            <Button asChild variant="outline" size="sm">
              <Link to="/dashboard/part-lookup"><Search aria-hidden />Part Lookup</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/dashboard/alternate-groups"><Layers aria-hidden />Part Alternates</Link>
            </Button>
          </nav>
        )}

        {canCreate && <ReceiptMatches result={receiptHits} />}
        {metadataFailed && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
            Inventory totals and locations could not be loaded.
            <Button variant="outline" size="sm" onClick={() => void retryMetadata()}>Retry</Button>
          </div>
        )}
        {!emptyCatalog && (
          <InventoryListFilterToolbar
            isMobile={isMobile}
            filters={filters}
            uniqueLocations={uniqueLocations}
            activeFilterCount={activeFilterCount}
            canExport={canCreate}
            items={paginatedDesktopRows.map(row => row.item)}
            scope={{ load: loadMatches, total, busy: Boolean(isPlaceholderData || loadingScope) }}
            toolbarControls={!isMobile ? desktopToolbarControls : undefined}
            density={!isMobile ? tablePrefs.density : undefined}
            onDensityChange={!isMobile ? tablePrefs.setDensity : undefined}
            healthSummary={!isMobile && inventoryListMetadata && !metadataFailed ? <InventoryHealthSummary metadata={metadata} matched={total}
              priced={resultPage ? resultPage.priced : viewModels.filter(row => !row.missingUnitCost).length}
              knownCost={resultPage ? resultPage.knownCost : viewModels.reduce((sum, row) => sum + row.inventoryValue, 0)}
            /> : undefined}
            quickFilterChips={<InventoryQuickFilterChips {...chipProps} />}
            onFilterChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
            onClearFilters={clearFilters}
          />
        )}

        {isMobile && quickFilters.length > 0 && (
          <InventoryQuickFilterChips {...chipProps} activeOnly />
        )}

        {viewModels.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <Package className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
              <h3 className="mb-2 text-lg font-semibold">
                {hasReceiptMatches ? 'Matching lots in Receiving' : hasActiveFilters ? 'No matching parts' : 'No inventory items'}
              </h3>
              <p className="mb-4 text-muted-foreground">
                {hasReceiptMatches
                  ? 'No catalog item matches. Open the receipt above before entering any stock.'
                  : hasActiveFilters
                    ? hasFilters ? 'No items match your filters.' : 'Try another part name or SKU.'
                    : canCreate
                      ? 'Get started by adding your first inventory item.'
                      : 'A parts manager or administrator can add items to this inventory.'}
              </p>
              {hasActiveFilters && <Button variant="outline" onClick={clearFilters}>{hasFilters ? 'Clear filters' : 'Clear search'}</Button>}
              {canCreate && !hasReceiptMatches && !hasActiveFilters && (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button onClick={handleAddItem}><Plus aria-hidden />Add Item</Button>
                  {emptyCatalog && <Button asChild variant="outline">
                    <Link to="/dashboard/inventory/receiving">Receive parts</Link>
                  </Button>}
                </div>
              )}
            </CardContent>
          </Card>
        ) : isMobile ? (
          <div className="space-y-4">
            <InventoryListMobileList
              items={paginatedMobileItems}
              search={filters.search}
              groupMembershipCounts={groupMembershipCounts}
              canCreate={canCreate}
              adjustPending={adjustMutation.isPending}
              onViewDetails={handleViewItem}
              onQuickAdjust={handleQuickAdjust}
              onShowQR={handleShowQRCode}
              onEdit={handleEditItem}
              onManageAlternateGroups={handleManageAlternateGroups}
            />
            <ListPaginationFooter
              testId="inventory-list-pagination-footer"
              totalItems={total}
              page={safeMobilePage}
              pageSize={mobilePageSize}
              pageSizeOptions={INVENTORY_MOBILE_PAGE_SIZE_OPTIONS}
              itemLabel="item"
              onPageChange={setMobilePage}
              onPageSizeChange={setMobilePageSize}
            />
          </div>
        ) : (
          <div className="space-y-4">
            <InventoryListDesktopTable
              rows={paginatedDesktopRows}
              filters={filters}
            columnVisibility={tablePrefs.columnVisibility}
            columnOrder={tablePrefs.columnOrder}
            columnSizing={tablePrefs.columnSizing}
            density={tablePrefs.density}
            canCreate={canCreate}
            adjustPending={adjustMutation.isPending}
            onColumnVisibilityChange={(visibility) =>
              tablePrefs.setColumnVisibility(visibility as Record<string, boolean>)
            }
            onColumnOrderChange={tablePrefs.setColumnOrder}
            onColumnSizingChange={tablePrefs.setColumnSizing}
            onSortChange={handleSortChange}
            onViewItem={handleViewItem}
            onQuickAdjust={handleQuickAdjust}
            onShowQR={handleShowQRCode}
            onEditItem={handleEditItem}
            onManageAlternateGroups={handleManageAlternateGroups}
          />
            <ListPaginationFooter
              testId="inventory-list-pagination-footer"
              totalItems={total}
              page={safeDesktopPage}
              pageSize={desktopPageSize}
              pageSizeOptions={INVENTORY_DESKTOP_PAGE_SIZE_OPTIONS}
              itemLabel="item"
              onPageChange={setDesktopPage}
              onPageSizeChange={setDesktopPageSize}
            />
          </div>
        )}

        {isMobile && canManage && (
          <InventoryPartsAccessFooterButton
            className="sm:hidden"
            onOpenPartsAccess={() => setShowManagersSheet(true)}
          />
        )}

        <InventoryListDialogs
          showForm={showForm && canCreate}
          showManagersSheet={showManagersSheet}
          showQRCode={showQRCode}
          selectedQRCodeItem={selectedQRCodeItem}
          editingItem={editingItem}
          onCloseForm={handleCloseForm}
          onCloseQRCode={() => {
            setShowQRCode(false);
            setSelectedQRCodeItem(null);
          }}
          onManagersSheetOpenChange={setShowManagersSheet}
        />
      </div>
    </Page>
  );
};

export default InventoryList;
