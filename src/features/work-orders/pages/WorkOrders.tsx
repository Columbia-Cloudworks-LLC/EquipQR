import { areRecordsOnAccessibleTeam } from '@/features/teams/utils/teamAccessScope';
import { canReadDashboardTeam } from '@/features/dashboard/utils/dashboardTeamScope';
import { AssignedVisits } from '../calendar/AssignedVisits';
import { usePlanClock } from '../hooks/usePlanClock';
import { isWorkOrderEditLocked } from '@/features/work-orders/utils/workOrderNotePermissions';
import { DEVICE_NAVIGATION_ENABLED } from '@/lib/flags';
import { PartsDesk } from '../commercial/PartsDesk';
import { WorkOrderAgenda } from '@/features/work-orders/calendar/WorkOrderAgenda';
import React, { lazy, Suspense, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Plus, ShieldCheck, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useTeamBasedWorkOrders, useTeamBasedAccess } from '@/features/teams/hooks/useTeamBasedWorkOrders';
import { useBatchAssignUnassignedWorkOrders } from '@/features/work-orders/hooks/useBatchAssignUnassignedWorkOrders';
import { useWorkOrderFiltering } from '@/features/work-orders/hooks/useWorkOrderFiltering';
import ListPaginationFooter from '@/components/common/ListPaginationFooter';
import { useUser } from '@/contexts/useUser';
import { UNASSIGNED_TEAM_ID } from '@/contexts/selected-team-context';
import { useSelectedTeam } from '@/hooks/useSelectedTeam';
import type { WorkOrder } from '@/features/work-orders/types/workOrder';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { SortDirection, SortField } from '@/features/work-orders/hooks/useWorkOrderFilters';
import Page from '@/components/layout/Page';
import { PaperworkLink } from '@/features/finished-paperwork/PaperworkLink';
import PageHeader from '@/components/layout/PageHeader';
import WorkOrderForm from '@/features/work-orders/components/WorkOrderForm';
import { SubmittedRequestsNotice } from '../components/SubmittedRequestsNotice';
import { WorkPlanningQueue } from '../components/WorkPlanningQueue';
import { WorkFollowUpQueue } from '../components/WorkFollowUpQueue';
import { WorkOfficeQueue } from '../components/WorkOfficeQueue';
import { WorkPaymentQueue } from '../components/WorkPaymentQueue';
import { AutoAssignmentBanner } from '@/features/work-orders/components/AutoAssignmentBanner';
import { WorkOrderFilters } from '@/features/work-orders/components/WorkOrderFilters';
import { WorkOrdersList } from '@/features/work-orders/components/WorkOrdersList';
import WorkOrderQRCodeDisplay from '@/features/work-orders/components/WorkOrderQRCodeDisplay';
import { WorkOrderDeleteConfirmDialog } from '@/features/work-orders/components/WorkOrderDeleteConfirmDialog';
import { useDeleteWorkOrder } from '@/features/work-orders/hooks/useDeleteWorkOrder';
import { useWorkOrderImageCount } from '@/features/work-orders/hooks/useWorkOrderImageCount';
import { useUnifiedPermissions } from '@/hooks/useUnifiedPermissions';
import type { MergedWorkOrder } from '@/features/work-orders/hooks/useOfflineMergedWorkOrders';
import { useOfflineMergedWorkOrders } from '@/features/work-orders/hooks/useOfflineMergedWorkOrders';
import { usePMTemplates } from '@/features/pm-templates/hooks/usePMTemplates';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { DraftInbox } from '@/features/pm-templates/automation/PMAutomation';
import { MobileListGlanceCount } from '@/components/common/MobileListGlanceCount';
import {
  applyCalendarDrag,
  applyDueWrite,
  calendarEditability,
  calendarDayInTimeZone,
  parseDue,
  parseUrlDate,
  persistDue,
  resolveWorkOrdersChrome,
  serializeChromeParams,
  toCalendarItems,
  WORK_ORDERS_VIEW_MODE_KEY,
  CalendarRangeToggle,
  WorkOrdersViewToggle,
  type CreateDuePrefill,
} from '@/features/work-orders/calendar';
import { WorkOrderCalendarPanel } from '@/features/work-orders/calendar/WorkOrderCalendarPanel';

const WorkOrderCalendar = lazy(async () => {
  const { WorkOrderCalendar: Calendar } = await import(
    '@/features/work-orders/calendar/WorkOrderCalendar'
  );
  return { default: Calendar };
});
import { useUpdateWorkOrder } from '@/features/work-orders/hooks/useWorkOrderUpdate';
import { filterWorkOrders } from '@/features/work-orders/hooks/workOrderFilterUtils';
import { mapToWorkOrderData } from '@/features/work-orders/utils/workOrderCardMappers';
import { getPreferenceLocalStorage, setPreferenceLocalStorage } from '@/lib/cookieConsent';

const VALID_SORT_FIELDS: readonly SortField[] = ['created', 'due_date', 'priority', 'status'];
const VALID_SORT_DIRECTIONS: readonly SortDirection[] = ['asc', 'desc'];

const pageTitle = DEVICE_NAVIGATION_ENABLED ? 'Work orders' : 'Work Orders';

const WorkOrders = () => {
  const [showCards, setShowCards] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [createPrefill, setCreatePrefill] = useState<CreateDuePrefill | null>(null);
  const [calendarEpoch, setCalendarEpoch] = useState(0);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [qrWorkOrder, setQrWorkOrder] = useState<WorkOrder | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WorkOrder | null>(null);
  const { currentOrganization } = useOrganization();
  const { currentUser } = useUser();
  const permissions = useUnifiedPermissions();
  const canCreateWorkOrders = permissions.workOrders.canCreateAny;
  const canDeleteWorkOrders = permissions.hasRole(['owner', 'admin']);
  const deleteWorkOrderMutation = useDeleteWorkOrder();
  const { data: deleteTargetImageData } = useWorkOrderImageCount(deleteTarget?.id ?? '');
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initializedFromUrl = useRef(false);
  const pendingUrlSort = useRef<string | null>(null);
  const { selectedTeamId, setSelectedTeamId } = useSelectedTeam();
  const focusReview = useRef(false);
  const results = useRef<HTMLElement>(null);
  const reviewRequested = searchParams.get('review') === 'submitted';

  const { userTeamIds, isManager, isLoading: teamAccessLoading } = useTeamBasedAccess();
  const {
    workOrders,
    totalFilteredCount,
    totalAccessibleCount,
    offlineCoverage,
    currentPage,
    pageSize,
    pageSizeOptions,
    filters,
    sortField,
    sortDirection,
    activePresets,
    isLoading: workOrdersLoading,
    isSearchUpdating,
    submitSearch,
    listError,
    retryList,
    hasActiveFilters,
    submittedSummary,
    submittedAcrossTeams,
    reviewSubmitted,
    assignmentBatch,
    assignmentFailed,
    retryAssignmentBatch,
    updateFilter,
    updateSort,
    toggleQuickFilter,
    clearAllFilters,
    setCurrentPage,
    setPageSize,
    getActiveFilterCount,
  } = useWorkOrderFiltering(permissions.context, reviewRequested);

  const batchAssignMutation = useBatchAssignUnassignedWorkOrders();

  // The scoped picker supplies equipment. Keep PM templates available offline too.
  usePMTemplates();

  const updateWorkOrder = useUpdateWorkOrder();
  // Desktop FullCalendar and mobile Agenda both display the device's calendar.
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const chrome = useMemo(() => resolveWorkOrdersChrome({
    urlDate: parseUrlDate(searchParams.get('date')),
    viewParam: searchParams.get('view'),
    rangeParam: searchParams.get('range'),
    woParam: searchParams.get('wo'),
    persist: getPreferenceLocalStorage(WORK_ORDERS_VIEW_MODE_KEY),
    isMobile,
    timeZone,
  }), [isMobile, searchParams, timeZone]);

  const creatingFromCalendar = showForm || createPrefill != null;
  const selectedWorkOrderId =
    chrome.surface === 'calendar' && !creatingFromCalendar
      ? chrome.selectedWorkOrderId
      : null;

  const { data: calendarServerRows = [], isLoading: calendarLoading, isError: calendarError, refetch: refetchCalendar } = useTeamBasedWorkOrders(
    {},
    // One authorized read for both the selected calendar and my visits.
    { enabled: chrome.surface === 'calendar', selectedTeamId: null },
  );
  const calendarMerged = useOfflineMergedWorkOrders(calendarServerRows);
  const accessibleOrders = useMemo(() => {
    if (chrome.surface !== 'calendar' || teamAccessLoading || currentOrganization?.userStatus !== 'active') return [];
    // Recheck persisted reads and pending offline creates against current access.
    return calendarMerged.filter(order => order.organization_id === currentOrganization.id &&
      (!order._isPendingSync || order.created_by === currentUser?.id) &&
      areRecordsOnAccessibleTeam(isManager, userTeamIds, order.teamId, order.equipmentTeamId, order.equipment?.team_id));
  }, [calendarMerged, chrome.surface, teamAccessLoading, currentOrganization, currentUser?.id, isManager, userTeamIds]);
  const calendarRows = useMemo(() => {
    if (!canReadDashboardTeam(selectedTeamId, userTeamIds, isManager)) return [];
    const effectiveTeamFilter =
      selectedTeamId === null
        ? filters.teamFilter
        : selectedTeamId === UNASSIGNED_TEAM_ID
          ? 'unassigned'
          : selectedTeamId;

    return filterWorkOrders(
      accessibleOrders,
      {
        ...filters,
        dueDateFilter: 'all',
        teamFilter: effectiveTeamFilter,
      },
      currentUser?.id,
    );
  }, [accessibleOrders, currentUser?.id, filters, selectedTeamId, userTeamIds, isManager]);

  const calendarNow = usePlanClock(accessibleOrders);
  const calendarItems = useMemo(() => {
    return calendarRows.flatMap((wo) => {
      return toCalendarItems(
        wo,
        calendarEditability({
          engineCanEdit: permissions.workOrders.getPermissions(mapToWorkOrderData(wo)).canEdit,
          status: wo.status,
          isOfflinePending: Boolean(wo._isPendingSync) || wo.id.startsWith('offline-'),
        }),
        timeZone,
        calendarNow,
      );
    });
  }, [calendarRows, permissions, timeZone, calendarNow]);

  const writeChrome = useCallback((patch: Parameters<typeof serializeChromeParams>[1]) => {
    setSearchParams(serializeChromeParams(chrome, patch, searchParams), { replace: true });
  }, [chrome, searchParams, setSearchParams]);

  const openCreate = useCallback((prefill: CreateDuePrefill | null = null) => {
    if (!canCreateWorkOrders) return;
    setCreatePrefill(prefill);
    setShowForm(true);
    if (chrome.surface === 'calendar') {
      writeChrome({ selectedWorkOrderId: null });
    }
  }, [canCreateWorkOrders, chrome.surface, writeChrome]);

  const persistCalendarDue = useCallback((workOrder: MergedWorkOrder, write: Parameters<typeof applyCalendarDrag>[2]) => {
    const editability = calendarEditability({
      engineCanEdit: permissions.workOrders.getPermissions(mapToWorkOrderData(workOrder)).canEdit,
      status: workOrder.status,
      isOfflinePending: Boolean(workOrder._isPendingSync) || workOrder.id.startsWith('offline-'),
    });
    const result = applyCalendarDrag(editability, parseDue(workOrder), write);
    if (result.kind === 'rejected') return;
    const nextDue = persistDue(result.due);
    updateWorkOrder.mutate(
      {
        workOrderId: workOrder.id,
        data: {
          dueDate: nextDue.dueDate ?? '',
          dueDateHasTime: nextDue.dueDateHasTime,
        },
      },
      { onError: () => setCalendarEpoch((epoch) => epoch + 1) },
    );
  }, [permissions, updateWorkOrder]);

  // Apply URL parameter filters on initial load.
  // The `team` parameter writes to the GLOBAL `useSelectedTeam` selection (not
  // the page-local filter) — the page is now driven by the TopBar selection,
  // so a deep link like `/dashboard/work-orders?team=<uuid>` updates the
  // global scope and the sync effect below mirrors it onto the page filter.
  // updateFilter and toggleQuickFilter are stable (useCallback in useWorkOrderFilters).
  useEffect(() => {
    if (initializedFromUrl.current) return;
    const date = searchParams.get('date');
    const team = searchParams.get('team');
    const status = searchParams.get('status');
    const sort = searchParams.get('sort');
    let didApply = false;

    if (team) {
      // 'all' in a deep link means "clear the team filter" (global scope = null).
      // 'unassigned' is already the UNASSIGNED_TEAM_ID sentinel value.
      // Any other value is treated as a team UUID.
      setSelectedTeamId(team === 'all' ? null : team);
      didApply = true;
    }
    if (date === 'overdue') {
      toggleQuickFilter('overdue');
      didApply = true;
    }
    if (status) {
      const validStatuses = ['active', 'submitted', 'accepted', 'assigned', 'in_progress', 'on_hold', 'completed', 'cancelled'];
      if (validStatuses.includes(status)) {
        updateFilter('statusFilter', status);
        didApply = true;
      }
    }
    if (sort) {
      const [field, direction, extra] = sort.split(':');
      const isValidField = VALID_SORT_FIELDS.includes(field as SortField);
      const isValidDirection = VALID_SORT_DIRECTIONS.includes(direction as SortDirection);

      if (extra === undefined && isValidField && isValidDirection) {
        pendingUrlSort.current = sort;
        updateSort(field as SortField, direction as SortDirection);
        didApply = true;
      }
    }

    if (didApply) {
      initializedFromUrl.current = true;
    }
  }, [searchParams, toggleQuickFilter, updateFilter, updateSort, setSelectedTeamId]);

  useEffect(() => {
    const defaultSortParam = 'created:desc';
    const nextSortParam = `${sortField}:${sortDirection}`;
    const currentSortParam = searchParams.get('sort') ?? defaultSortParam;

    // On entry the filters still hold their default sort. Wait for the URL
    // sort to take effect before allowing local changes to rewrite that link.
    if (currentSortParam === pendingUrlSort.current && currentSortParam !== nextSortParam) return;
    pendingUrlSort.current = null;
    if (currentSortParam === nextSortParam) {
      return;
    }

    const nextSearchParams = new URLSearchParams(searchParams);
    if (nextSortParam === defaultSortParam) {
      nextSearchParams.delete('sort');
    } else {
      nextSearchParams.set('sort', nextSortParam);
    }
    setSearchParams(nextSearchParams, { replace: true });
  }, [searchParams, setSearchParams, sortDirection, sortField]);

  const handleFilterChange: typeof updateFilter = (key, value) => {
    updateFilter(key, value);
    const next = new URLSearchParams(searchParams);
    if (key === 'statusFilter' && next.has('status')) {
      if (value !== 'submitted') next.delete('review');
      if (value === 'all') next.delete('status');
      else next.set('status', value);
    } else if (key === 'dueDateFilter' && value !== 'overdue' && next.get('date') === 'overdue') {
      next.delete('date');
    } else return;
    setSearchParams(next, { replace: true });
  };

  const handleQuickFilter = (preset: string) => {
    if (searchParams.get('date') === 'overdue' && (preset !== 'overdue' || activePresets.has('overdue'))) {
      const next = new URLSearchParams(searchParams);
      next.delete('date');
      setSearchParams(next, { replace: true });
    }
    toggleQuickFilter(preset as import('@/features/work-orders/hooks/useWorkOrderFilters').QuickFilterPreset);
    setShowMobileFilters(false);
  };



  const handleShowQR = useCallback((workOrder: WorkOrder) => {
    setQrWorkOrder(workOrder);
  }, []);

  const handlePrintFieldWorksheet = useCallback(() => {
    if (!qrWorkOrder) return;
    setQrWorkOrder(null);
    navigate(`/dashboard/work-orders/${qrWorkOrder.id}?action=download-worksheet`);
  }, [navigate, qrWorkOrder]);

  const handleDeleteClick = useCallback((workOrder: WorkOrder) => {
    if ((workOrder as MergedWorkOrder)._isPendingSync) {
      toast.info('Pending sync', {
        description: 'Delete is available after the work order syncs.',
      });
      return;
    }
    setDeleteTarget(workOrder);
  }, []);

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    if (!canDeleteWorkOrders) {
      setDeleteTarget(null);
      return;
    }
    try {
      await deleteWorkOrderMutation.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
    } catch {
      // Error is handled in the mutation
    }
  };

  const isLoading = teamAccessLoading || workOrdersLoading;

  useEffect(() => {
    if (focusReview.current && !isLoading && results.current) {
      focusReview.current = false;
      results.current.focus();
    }
  }, [isLoading, reviewRequested, currentPage, filters]);

  if (isLoading) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <PageHeader 
          title={pageTitle}
          description="Loading team-based work orders..." 
        />
        <div className="grid gap-6">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-32 bg-muted animate-pulse rounded" />
          ))}
        </div>
      </Page>
    );
  }


  if (!isManager && userTeamIds.length === 0) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <PageHeader
          title={pageTitle}
          description="Ask an organization admin to add you to a team to see its work orders."
          actions={<Button variant="outline" onClick={() => navigate('/dashboard/organization/settings#access')}>View my access</Button>}
        />
      </Page>
    );
  }

  // Generate meta badge based on access level
  const getAccessBadge = () => {
    if (isManager) {
      return (
        <Badge variant="secondary" className="text-xs gap-1">
          <ShieldCheck className="h-3 w-3" />
          Admin
        </Badge>
      );
    } else if (userTeamIds.length > 0) {
      return (
        <Badge variant="outline" className="text-xs gap-1">
          <Users className="h-3 w-3" />
          {userTeamIds.length} team{userTeamIds.length === 1 ? '' : 's'}
        </Badge>
      );
    }
    return null;
  };

  const selectedCalendarWorkOrder = selectedWorkOrderId
    ? calendarRows.find((row) => row.id === selectedWorkOrderId)
    : undefined;
  const createDuePersist = createPrefill
    ? persistDue(applyDueWrite({ kind: 'none' }, createPrefill))
    : null;

  const resetListFilters = () => {
    clearAllFilters();
    const next = new URLSearchParams(searchParams);
    next.delete('status');
    next.delete('review');
    if (next.get('date') === 'overdue') next.delete('date');
    setSearchParams(next, { replace: true });
  };

  const handleReview = (allTeams = false) => {
    initializedFromUrl.current = true;
    focusReview.current = true;
    // Override the saved calendar only for this review.
    const next = serializeChromeParams(chrome, { surface: 'list', selectedWorkOrderId: null }, searchParams);
    next.delete('date');
    next.set('view', 'list');
    next.set('status', 'submitted');
    next.set('review', 'submitted');
    next.set('sort', 'created:asc');
    if (allTeams) next.set('team', 'all');
    else if (next.has('team')) next.set('team', selectedTeamId ?? 'all');
    // Commit the router and filters together so the sort effect cannot
    // write the old calendar or status back over the new list URL.
    React.startTransition(() => {
      if (allTeams) setSelectedTeamId(null);
      reviewSubmitted();
      setShowMobileFilters(false);
      setSearchParams(next, { replace: true });
    });
  };

  const showingSubmitted = reviewRequested && chrome.surface === 'list' && filters.statusFilter === 'submitted' &&
    !filters.searchQuery && getActiveFilterCount() === 1 && sortField === 'created' && sortDirection === 'asc';
  const submissionScope = selectedTeamId === UNASSIGNED_TEAM_ID ? 'Equipment without a team'
    : selectedTeamId ? 'Selected team' : submittedSummary?.managedTeamsOnly ? 'Teams you manage' : 'All teams';

  return (
    <Page maxWidth="7xl" padding="responsive">
      <div className="space-y-4">
        <PageHeader 
          title={pageTitle}
          meta={isMobile ? undefined : getAccessBadge()}
          inlineMetaOnMobile
          inlineActions
          actions={
            <>
              {!isMobile && canDeleteWorkOrders && currentOrganization && (
                <PartsDesk key={currentOrganization.id} org={currentOrganization.id} />
              )}
              {canCreateWorkOrders && <Button
                type="button"
                data-testid="create-work-order-button"
                onClick={() => openCreate(null)}
                aria-label={isMobile ? 'Create work order' : undefined}
              >
                <Plus aria-hidden />
                {isMobile ? 'New order' : 'Create Work Order'}
              </Button>}
            </>
          }
        />

        {!DEVICE_NAVIGATION_ENABLED && currentOrganization && <PaperworkLink org={currentOrganization.id} />}
        {isMobile && canDeleteWorkOrders && currentOrganization && <PartsDesk key={currentOrganization.id} org={currentOrganization.id} />}
        {canDeleteWorkOrders && currentOrganization && <DraftInbox key={'draft-inbox-' + currentOrganization.id} org={currentOrganization.id} />}

        {submittedSummary && (
          <SubmittedRequestsNotice
            summary={submittedSummary}
            description={submissionScope + (showingSubmitted ? ' · Oldest first' : ' · Review clears list filters and shows oldest first.')}
            action={showingSubmitted ? 'Clear review' : 'Review submitted'}
            onReview={showingSubmitted ? resetListFilters : () => handleReview()}
          />
        )}

        {submittedAcrossTeams && (
          <SubmittedRequestsNotice
            summary={submittedAcrossTeams}
            heading={submittedAcrossTeams.managedTeamsOnly ? 'Teams you manage' : 'All teams, including equipment without a team'}
            description={(submittedAcrossTeams.outside === undefined ? '' : submittedAcrossTeams.outside + ' outside this selection. ') +
              'Switch to All teams and clear list filters to review oldest first.'}
            action={submittedAcrossTeams.managedTeamsOnly ? 'Review managed teams' : 'Review all teams'}
            onReview={() => handleReview(true)}
          />
        )}

        <WorkPlanningQueue />
        <WorkFollowUpQueue />
        <WorkOfficeQueue />
        <WorkPaymentQueue />

        {assignmentFailed && (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
            Couldn’t check for unassigned work orders.
            <Button variant="outline" size="sm" onClick={() => void retryAssignmentBatch()}>Retry assignment check</Button>
          </div>
        )}

        {currentOrganization && assignmentBatch && (
          <AutoAssignmentBanner
            unassignedCount={assignmentBatch.total}
            key={currentOrganization.id + assignmentBatch.orders.map(order => order.id).join(',')}
            orders={assignmentBatch.orders}
            onAssignAll={() => batchAssignMutation.mutate({
              organizationId: currentOrganization.id, ids: assignmentBatch.orders.map(order => order.id),
            })}
            isAssigning={batchAssignMutation.isPending}
          />
        )}

        <div className={cn(isMobile && 'space-y-2.5', !isMobile && 'space-y-4')}>
          <div
            className={
              isMobile
                ? 'sticky top-0 z-sticky -mx-3 bg-background/95 px-3 pb-1 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-4 sm:px-4'
                : undefined
            }
          >
            {isMobile && (
              <WorkOrdersViewToggle
                isMobile
                surface={chrome.surface}
                onChange={(surface) => {
                  setPreferenceLocalStorage(WORK_ORDERS_VIEW_MODE_KEY, surface);
                  writeChrome({
                    surface,
                    selectedWorkOrderId: null,
                    ...(surface === 'calendar'
                      ? { anchor: calendarDayInTimeZone(Date.now(), timeZone) }
                      : {}),
                  });
                }}
                className="mb-2"
              />
            )}
            <WorkOrderFilters
              filters={filters}
              activeFilterCount={getActiveFilterCount() - (chrome.surface === 'calendar' && filters.dueDateFilter !== 'all' ? 1 : 0)}
              activePresets={activePresets}
              showMobileFilters={showMobileFilters}
              onShowMobileFiltersChange={setShowMobileFilters}
              onFilterChange={handleFilterChange}
              onSearchSubmit={submitSearch}
              isSearchUpdating={isSearchUpdating}
              onClearFilters={resetListFilters}
              onQuickFilter={handleQuickFilter}
              sortField={sortField}
              sortDirection={sortDirection}
              onSortChange={updateSort}
              hideDueDateFilter={chrome.surface === 'calendar'}
              showSearchAndSort={chrome.surface === 'list'}
              rangeToggle={
                chrome.surface === 'calendar' && !isMobile ? (
                  <CalendarRangeToggle
                    range={chrome.range}
                    onChange={(range) => writeChrome({ range })}
                  />
                ) : undefined
              }
              viewToggle={
                isMobile ? undefined : (
                  <WorkOrdersViewToggle
                    surface={chrome.surface}
                    showCards={showCards}
                    onShowCardsChange={setShowCards}
                    onChange={(surface) => {
                      setPreferenceLocalStorage(WORK_ORDERS_VIEW_MODE_KEY, surface);
                      writeChrome({ surface, selectedWorkOrderId: surface === 'list' ? null : selectedWorkOrderId });
                    }}
                  />
                )
              }
            />
          </div>

          {chrome.surface === 'list' ? (
            <section ref={results} tabIndex={-1} aria-label={showingSubmitted ? 'Submitted requests' : 'Work order results'}
              className="space-y-3 scroll-mt-40 focus-visible:outline-ring">
            {listError && !isSearchUpdating && (
              <div role="alert" className="space-y-2">
                <p>Work orders could not be loaded.</p>
                <Button variant="outline" onClick={() => void retryList()}>Retry work orders</Button>
              </div>
            )}
            {offlineCoverage && !isSearchUpdating && (
              <p role="status" className="text-sm text-muted-foreground">
                {offlineCoverage === 'unavailable'
                  ? "Work orders aren't available offline yet. Reconnect to load your work orders."
                  : workOrders.length === 0
                    ? 'No matches in available offline records. Reconnect to search all work orders.'
                    : 'Showing available work orders. Reconnect to search all work orders.'}
              </p>
            )}
            {(workOrders.length > 0 || (!isSearchUpdating && !listError && !offlineCoverage)) && (
              <WorkOrdersList
                showCards={showCards}
                workOrders={workOrders}
                hasActiveFilters={hasActiveFilters}
                searchOnly={!!filters.searchQuery.trim() && getActiveFilterCount() === 0}
                activePresets={activePresets}
                onClearFilters={resetListFilters}
                canCreate={canCreateWorkOrders}
                onShowQR={handleShowQR}
                canDelete={canDeleteWorkOrders}
                onDeleteClick={handleDeleteClick}
              />
            )}
            <ListPaginationFooter
              totalItems={totalFilteredCount}
              page={currentPage}
              pageSize={pageSize}
              pageSizeOptions={pageSizeOptions}
              itemLabel="work order"
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
            />
            </section>
          ) : calendarLoading && calendarItems.length === 0 ? (
            <p role="status">Loading work orders…</p>
          ) : calendarError && calendarItems.length === 0 ? (
            <div role="alert" className="space-y-2">
              <p>Work orders could not be loaded.</p>
              <Button variant="outline" onClick={() => void refetchCalendar()}>Retry work orders</Button>
            </div>
          ) : (
            <>
              {calendarError && (
                <div role="status" className="flex items-center justify-between gap-2 p-2 rounded-md bg-destructive/10 text-destructive text-sm mb-2">
                  <span>Failed to refresh latest work orders.</span>
                  <Button size="sm" variant="outline" onClick={() => void refetchCalendar()}>Retry</Button>
                </div>
              )}
              <AssignedVisits orders={accessibleOrders} userId={currentUser?.id} now={calendarNow} />
              {isMobile ? (
                <WorkOrderAgenda
                  items={calendarItems}
                  range={chrome.range}
                  anchor={chrome.anchor}
                  onDateChange={(anchor) => writeChrome({ anchor, selectedWorkOrderId: null })}
                  onRangeChange={(range) => writeChrome({ range, selectedWorkOrderId: null })}
                  onSelect={(workOrderId) => writeChrome({ selectedWorkOrderId: workOrderId })}
                />
              ) : (
                <Suspense fallback={<div className="min-h-[24rem]" aria-busy="true" />}>
              <WorkOrderCalendar
                key={calendarEpoch}
                canCreate={canCreateWorkOrders}
                items={calendarItems}
                range={chrome.range}
                anchor={chrome.anchor}
                selectedWorkOrderId={selectedWorkOrderId}
                onIntent={(intent) => {
                  if (intent.type === 'select') {
                    setShowForm(false);
                    setCreatePrefill(null);
                    writeChrome({ selectedWorkOrderId: intent.workOrderId });
                    return;
                  }
                  if (intent.type === 'create') {
                    openCreate(intent.prefill);
                    return;
                  }
                  const wo = calendarRows.find((row) => row.id === intent.workOrderId);
                  if (!wo) return;
                  persistCalendarDue(wo, intent.write);
                }}
                onChromeChange={(next) => writeChrome(next)}
              />
            </Suspense>
            )}
            </>
          )}

          {isMobile && chrome.surface === 'list' && !offlineCoverage && hasActiveFilters && totalAccessibleCount > totalFilteredCount && (
            <MobileListGlanceCount
              resultCount={totalFilteredCount}
              totalCount={totalAccessibleCount}
              hasActiveFilters={hasActiveFilters}
              singularLabel="work order"
              pluralLabel="work orders"
              className="border-t pt-4"
            />
          )}
        </div>

      {selectedCalendarWorkOrder ? (
        <WorkOrderCalendarPanel
          workOrder={selectedCalendarWorkOrder}
          now={calendarNow}
          editability={calendarEditability({
            engineCanEdit: permissions.workOrders.getPermissions(mapToWorkOrderData(selectedCalendarWorkOrder)).canEdit,
            status: selectedCalendarWorkOrder.status,
            isOfflinePending:
              Boolean(selectedCalendarWorkOrder._isPendingSync)
              || selectedCalendarWorkOrder.id.startsWith('offline-'),
          })}
          onClose={() => writeChrome({ selectedWorkOrderId: null })}
          onDueWrite={(write) => persistCalendarDue(selectedCalendarWorkOrder, write)}
        />
      ) : null}

      <WorkOrderForm
        open={showForm}
        onClose={() => {
          setShowForm(false);
          setCreatePrefill(null);
        }}
        prefillDueDate={createDuePersist?.dueDate}
        prefillHasTime={createDuePersist?.dueDateHasTime ?? false}
        stayOnList={chrome.surface === 'calendar'}
        onCreated={(workOrderId) => {
          setShowForm(false);
          setCreatePrefill(null);
          writeChrome({ selectedWorkOrderId: workOrderId });
        }}
      />


      <WorkOrderQRCodeDisplay
        open={qrWorkOrder !== null}
        onClose={() => setQrWorkOrder(null)}
        workOrderId={qrWorkOrder?.id ?? ''}
        workOrderTitle={qrWorkOrder?.title}
        identity={qrWorkOrder ?? undefined}
        onPrintFieldWorksheet={handlePrintFieldWorksheet}
        showFieldWorksheet={isManager && !!qrWorkOrder && !isWorkOrderEditLocked(qrWorkOrder.status)}
      />

      <WorkOrderDeleteConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        identity={deleteTarget ?? undefined}
        imageData={deleteTargetImageData}
        isDeleting={deleteWorkOrderMutation.isPending}
        onConfirm={handleDeleteConfirm}
      />
      </div>
    </Page>
  );
};

export default WorkOrders;
