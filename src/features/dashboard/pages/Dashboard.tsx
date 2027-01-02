import { isDashboardQuery } from '@/lib/queryKeys/dashboard';
import { DEVICE_NAVIGATION_ENABLED } from '@/lib/flags';
import { GoogleReviewPrompt } from '@/features/reviews/components/GoogleReviewPrompt';
import { InvitationInbox } from '@/features/organization/components/InvitationInbox';
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { Settings2, RotateCcw, AlertTriangle, RefreshCw, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { useUnifiedPermissions } from '@/hooks/useUnifiedPermissions';
import { useSession } from '@/hooks/useSession';
import { formatStatus, isOverdue } from '@/features/work-orders/utils/workOrderHelpers';
import { resolveWorkOrderAssignment } from '@/features/work-orders/utils/resolveWorkOrderAssignment';
import { useOrganization } from '@/contexts/OrganizationContext';
import {
  useTeamBasedDashboardAccess,
  useTeamBasedDashboardStats,
  useTeamBasedEquipment,
  useTeamBasedRecentWorkOrders,
} from '@/features/teams/hooks/useTeamBasedDashboard';
import { useDashboardPMStatuses } from '@/features/equipment/hooks/useEquipmentPMStatus';
import { useDashboardLayout } from '@/features/dashboard/hooks/useDashboardLayout';
import { DashboardGrid } from '@/features/dashboard/components/DashboardGrid';
import { WidgetCatalog } from '@/features/dashboard/components/WidgetCatalog';
import { WidgetManager } from '@/features/dashboard/components/WidgetManager';
import { DashboardNoTeamsCard } from '@/features/dashboard/components/DashboardNoTeamsCard';
import { DashboardStatsGrid } from '@/features/dashboard/components/DashboardStatsGrid';
import { FirstJob } from '@/features/onboarding/components/FirstJob';
import { ProvisionedYardQuickBooksPrompt } from '@/features/onboarding/components/ProvisionedYardQuickBooksPrompt';
import { LoadError } from '@/components/common/LoadError';
import Page from '@/components/layout/Page';
import { PaperworkLink } from '@/features/finished-paperwork/PaperworkLink';
import PageHeader from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useToast } from '@/hooks/use-toast';
import { useQueryClient } from '@tanstack/react-query';
import { useIsMobile } from '@/hooks/use-mobile';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useSelectedTeam } from '@/hooks/useSelectedTeam';
import { useWorkOrderPermissionLevels } from '@/features/work-orders/hooks/useWorkOrderPermissionLevels';
import { useSubmittedRequests } from '@/features/work-orders/hooks/useSubmittedRequests';
import { SubmittedRequestsNotice } from '@/features/work-orders/components/SubmittedRequestsNotice';
import { WorkPlanningQueue } from '@/features/work-orders/components/WorkPlanningQueue';
import { WorkFollowUpQueue } from '@/features/work-orders/components/WorkFollowUpQueue';
import { WorkOfficeQueue } from '@/features/work-orders/components/WorkOfficeQueue';
import { WorkPaymentQueue } from '@/features/work-orders/components/WorkPaymentQueue';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import MobileDashboardHero from '@/features/dashboard/components/MobileDashboardHero';
import { useCanViewWorkOrderCosts } from '@/features/work-orders/hooks/useCanViewWorkOrderCosts';
import {
  filterWidgetsForCostVisibility,
  mergeVisibleWidgetOrder,
} from '@/features/dashboard/registry/widgetRegistry';
import { prioritizeWorkOrdersForDashboard } from '@/features/dashboard/utils/prioritizeWorkOrdersForDashboard';

type DashboardRoleBucket = 'technician_requestor' | 'manager_admin' | 'viewer';

const pageTitle = DEVICE_NAVIGATION_ENABLED ? 'Home' : 'Dashboard';

const Dashboard = () => {
  useDocumentTitle('Dashboard');
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const { currentOrganization, isLoading: orgLoading } = useOrganization();
  const { toast } = useToast();
  const organizationId = currentOrganization?.id;
  const { hasTeamAccess, userTeamIds, isLoading: accessLoading } = useTeamBasedDashboardAccess();
  const { selectedTeamId } = useSelectedTeam();
  const { isManager, isTechnician: technicianOnAnyTeam } = useWorkOrderPermissionLevels();
  const { teamMemberships, error: membershipError } = useTeamMembership();
  const { refreshSession } = useSession();
  const selectedRole = teamMemberships.find(team => team.team_id === selectedTeamId)?.role;
  const isTechnician = selectedTeamId ? selectedRole === 'technician' : technicianOnAnyTeam;
  const canViewWorkOrderCosts = useCanViewWorkOrderCosts();

  // Keep the dispatch inbox independent of the current team and the short priority list.
  const { context: dispatcher } = useUnifiedPermissions();
  const online = useBrowserOnline();
  const accessReady = organizationId && !orgLoading && !accessLoading && hasTeamAccess && !membershipError;
  const { summary: submitted, refetch: refreshSubmitted } = useSubmittedRequests({
    organization: currentOrganization,
    user: accessReady && dispatcher?.userId === user?.id ? dispatcher : null,
    userTeamIds,
    selectedTeamId: null,
  }, online);
  const submittedScope = submitted?.managedTeamsOnly
    ? 'Teams you manage.'
    : 'All teams, including equipment without a team.';

  const {
    activeWidgets,
    isLoading: layoutLoading,
    syncPending,
    syncError,
    retrySync,
    retrySave,
    updateWidgetOrder,
    addWidget,
    removeWidget,
    resetToDefault,
  } = useDashboardLayout(organizationId);
  const queryClient = useQueryClient();
  const equipmentQuery = useTeamBasedEquipment(organizationId);
  const scopedEquipment = equipmentQuery.data;
  const statsQuery = useTeamBasedDashboardStats(organizationId);
  const { data: dashboardStats, dataUpdatedAt } = statsQuery;
  const pmQuery = useDashboardPMStatuses(organizationId, scopedEquipment);
  const pmStatuses = pmQuery.data;
  const roleBucket: DashboardRoleBucket = useMemo(() => {
    if (isManager) return 'manager_admin';
    if (selectedTeamId) {
      if (selectedRole === 'manager' || selectedRole === 'owner') return 'manager_admin';
      return selectedRole === 'viewer' ? 'viewer' : 'technician_requestor';
    }
    const managesTeam = teamMemberships.some((m) => m.role === 'manager' || m.role === 'owner');
    if (managesTeam) return 'manager_admin';
    const onlyViewer =
      teamMemberships.length > 0 && teamMemberships.every((m) => m.role === 'viewer');
    if (onlyViewer) return 'viewer';
    return 'technician_requestor';
  }, [isManager, teamMemberships, selectedRole, selectedTeamId]);

  const ordersQuery = useTeamBasedRecentWorkOrders(organizationId, true,
    roleBucket === 'technician_requestor' && user?.id
      ? { field: isTechnician ? 'assignee_id' : 'created_by', userId: user.id }
      : undefined);
  const { data: recentWorkOrders = [] } = ordersQuery;
  const overdueCount = dashboardStats?.overdueWorkOrders ?? 0;
  const overdueMachines = useMemo(() => {
    const ids = new Set(pmStatuses?.filter(s => s.is_overdue).map(s => s.equipment_id));
    return (scopedEquipment ?? []).filter(machine => ids.has(machine.id));
  }, [pmStatuses, scopedEquipment]);
  const needsAttentionCount =
    (dashboardStats?.maintenanceEquipment ?? 0) + (dashboardStats?.inactiveEquipment ?? 0);

  const queue = useMemo(() => {
    const open = recentWorkOrders.filter(order => order.status !== 'completed' && order.status !== 'cancelled');
    const personal = roleBucket === 'technician_requestor' && user?.id
      ? open.filter(order => isTechnician
        ? resolveWorkOrderAssignment(order).id === user.id
        : order.created_by === user.id)
      : [];
    const title = personal.length
      ? (isTechnician ? 'Assigned to me' : 'My open requests')
      : roleBucket === 'manager_admin' ? 'Priority work orders' : 'Open team work';
    return {
      title,
      orders: personal.length ? personal : open,
    };
  }, [isTechnician, recentWorkOrders, roleBucket, user?.id]);
  // An order can become overdue even when a refresh returns identical data.
  const priorityOrders = prioritizeWorkOrdersForDashboard(queue.orders, isMobile ? 3 : 5);

  // Requestors/viewers must stay oblivious to cost data — strip cost widgets
  // from the grid, the reorder manager, and the catalog for those roles.
  const costSafeWidgets = useMemo(
    () => filterWidgetsForCostVisibility(activeWidgets, canViewWorkOrderCosts),
    [activeWidgets, canViewWorkOrderCosts]
  );

  const { formatDateTime } = useFormatTimestamp();
  const lastUpdatedText = dataUpdatedAt
    ? 'Stats updated at ' + formatDateTime(new Date(dataUpdatedAt))
    : null;

  const showFirstJob = !selectedTeamId && !statsQuery.isError && dashboardStats?.completedWorkOrders === 0 &&
    !ordersQuery.isError && !!ordersQuery.data && (!dashboardStats.openWorkOrders || priorityOrders.length > 0) &&
    (currentOrganization?.userRole === 'owner' || currentOrganization?.userRole === 'admin');
  const alerts = (overdueCount > 0 || needsAttentionCount > 0 || overdueMachines.length > 0) && (
    <section
      aria-label="Needs review"
      className="divide-y rounded-lg border border-destructive/25 bg-destructive/5 px-3 text-sm font-medium"
      data-testid={isMobile ? 'dashboard-mobile-alert-card' : undefined}
    >
      {overdueCount > 0 && (
        <Link to="/dashboard/work-orders?date=overdue" className="flex min-h-11 items-center gap-2 hover:underline">
          <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
          {overdueCount} overdue work order{overdueCount === 1 ? '' : 's'}
          <ChevronRight className="ml-auto size-4 shrink-0" aria-hidden />
        </Link>
      )}
      {needsAttentionCount > 0 && (
        <Link to="/dashboard/equipment?status=out_of_service" className="flex min-h-11 items-center gap-2 hover:underline">
          <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
          {needsAttentionCount} {needsAttentionCount === 1 ? 'machine needs' : 'machines need'} attention (maintenance or inactive)
          <ChevronRight className="ml-auto size-4 shrink-0" aria-hidden />
        </Link>
      )}
      {overdueMachines.length > 0 && (
        <details>
          <summary className="cursor-pointer py-3 hover:underline">
            Preventive maintenance overdue ({overdueMachines.length})
          </summary>
          <ul className="max-h-56 overflow-auto">
            {overdueMachines.map(machine => (
              <li key={machine.id}>
                <Link className="flex min-h-11 items-center justify-between gap-2 wrap-anywhere underline" to={'/dashboard/equipment/' + machine.id}>
                  {machine.name}<ChevronRight className="size-4 shrink-0" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );

  const [managerOpen, setManagerOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);

  const handleResetLayout = useCallback(() => {
    resetToDefault();
    toast({
      title: 'Dashboard layout reset',
      description: 'Your default widget layout has been restored.',
    });
  }, [resetToDefault, toast]);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const refreshDashboard = useCallback(() => {
    if (!organizationId) return;
    return queryClient.refetchQueries({
      type: 'active',
      predicate: ({ queryKey }) => isDashboardQuery(queryKey, organizationId),
    }, { cancelRefetch: false });
  }, [organizationId, queryClient]);

  // Refresh all mounted widgets on a single foreground clock. Independent
  // timers can show a completed order as both open and closed on one screen.
  useEffect(() => {
    if (!organizationId || !hasTeamAccess) return;
    const refreshVisible = () => {
      if (!document.hidden && navigator.onLine) void refreshDashboard();
    };
    const timer = setInterval(refreshVisible, 60_000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [organizationId, hasTeamAccess, refreshDashboard]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([refreshDashboard(), refreshSubmitted?.({ cancelRefetch: false })]);
    } finally {
      setIsRefreshing(false);
    }
  }, [refreshDashboard, refreshSubmitted]);

  const handleReorderSave = useCallback(
    (newOrder: string[]) => {
      updateWidgetOrder(mergeVisibleWidgetOrder(activeWidgets, costSafeWidgets, newOrder));
    },
    [activeWidgets, costSafeWidgets, updateWidgetOrder]
  );

  const isLoading = orgLoading || accessLoading || layoutLoading;

  useEffect(() => {
    if (import.meta.env.VITEST) return;
    const timer = setTimeout(() => {
      void import('@/features/equipment/pages/Equipment');
      void import('@/features/work-orders/pages/WorkOrders');
      void import('@/features/inventory/pages/InventoryList');
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  if (!currentOrganization) {
    return (
      <Page maxWidth="full" padding="responsive">
        <PageHeader
          title={pageTitle}
          description="Select an organization to view your dashboard."
        />
      </Page>
    );
  }

  if (!isLoading && membershipError) {
    return (
      <Page maxWidth="full" padding="responsive">
        <PageHeader title={pageTitle} />
        <LoadError label="team memberships" retry={() => void refreshSession(true)} />
      </Page>
    );
  }

  if (!isLoading && !hasTeamAccess) {
    return (
      <Page maxWidth="full" padding="responsive">
        <PageHeader
          title={pageTitle}
          description={`Welcome to ${currentOrganization.name}`}
        />
        {user?.id && <InvitationInbox userId={user.id} />}
        <PaperworkLink org={currentOrganization.id} />
        <DashboardNoTeamsCard organizationName={currentOrganization.name} />
      </Page>
    );
  }

  if (isLoading) {
    return (
      <Page maxWidth="full" padding="responsive">
        {isMobile ? (
          <h1 className="sr-only">{pageTitle}</h1>
        ) : (
          <PageHeader title={pageTitle} description="Loading your fleet overview..." />
        )}
        <DashboardStatsGrid
          stats={null}
          activeWorkOrdersCount={0}
          needsAttentionCount={0}
          isLoading
        />
      </Page>
    );
  }

  const toolbar = (
    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
      {lastUpdatedText && (
        <span className="text-xs text-muted-foreground hidden lg:inline mr-1">{lastUpdatedText}</span>
      )}
      <Button
        variant="ghost"
        size="icon"
        className="size-11 md:size-9"
        onClick={handleRefresh}
        disabled={isRefreshing}
        title="Refresh dashboard data"
      >
        <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
        <span className="sr-only">Refresh dashboard</span>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button disabled={syncPending || syncError} variant="ghost" size="icon" className="size-11 md:size-9" title="Dashboard settings">
            <Settings2 className="h-4 w-4" />
            <span className="sr-only">Dashboard settings</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={() => setManagerOpen(true)}>
            <Settings2 className="mr-2 h-4 w-4" />
            Customize widgets
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handleResetLayout}>
            <RotateCcw className="mr-2 h-4 w-4" />
            Reset layout
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  return (
    <Page maxWidth="full" padding="responsive">
      <div className="max-w-[1600px] mx-auto">
        <div className="flex flex-col space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <PageHeader title={pageTitle} />
            </div>
            {toolbar}
          </div>

          {submitted && (
            <section aria-label="Submitted requests">
              <SubmittedRequestsNotice
                summary={submitted}
                description={submittedScope + (selectedTeamId ? ' Review switches the team filter to All teams.' : '')}
                action="Review oldest first"
                to="/dashboard/work-orders?team=all&view=list&status=submitted&review=submitted&sort=created:asc"
              />
            </section>
          )}
          <WorkPlanningQueue onDashboard />
          <WorkFollowUpQueue onDashboard />
          <WorkOfficeQueue onDashboard />
          <WorkPaymentQueue onDashboard />
          {alerts}
          {user?.id && <InvitationInbox userId={user.id} />}
          {showFirstJob && (
              <FirstJob org={currentOrganization.id} equipmentCount={dashboardStats.totalEquipment}
                order={priorityOrders[0]?.id} />
            )}
          <ProvisionedYardQuickBooksPrompt />

          <div className="empty:hidden"><PaperworkLink org={currentOrganization.id} /></div>
          {isMobile && !showFirstJob && dashboardStats?.totalEquipment !== 0 && <MobileDashboardHero />}
          {syncError && <LoadError label="your dashboard layout" retry={retrySync} />}
          {retrySave && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 text-sm">
              <span>Couldn’t save your dashboard layout to your account.</span>
              <Button variant="outline" onClick={retrySave}>Retry save</Button>
            </div>
          )}
          {(statsQuery.isPaused || equipmentQuery.isPaused || pmQuery.isPaused || ordersQuery.isPaused) && (
            <p role="status">Reconnect to refresh the dashboard. Some information may be unavailable or out of date.</p>
          )}
          {(equipmentQuery.isError || pmQuery.isError) && (
            <LoadError label="maintenance alerts" retry={() => {
              void equipmentQuery.refetch();
              void pmQuery.refetch();
            }} />
          )}
          {statsQuery.isError && !costSafeWidgets.includes('stats-grid') && (
            <LoadError label="dashboard totals" retry={statsQuery.refetch} />
          )}
          {ordersQuery.isError && (
            <LoadError label="priority work orders" retry={ordersQuery.refetch} />
          )}

          {priorityOrders.length > 0 && (
            <section aria-label="Priority open work" className="overflow-hidden rounded-lg border bg-card">
              <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-3 md:px-4">
                <h2 className="text-sm font-semibold">{queue.title}</h2>
                <Button asChild variant="ghost" size="sm" className="-mr-2 gap-1">
                  <Link to="/dashboard/work-orders">All orders <ChevronRight aria-hidden /></Link>
                </Button>
              </div>
              <ul className="divide-y">
                {priorityOrders.map(order => {
                  const assignment = resolveWorkOrderAssignment(order);
                  const late = isOverdue(order.due_date, order.status, order.due_date_has_time);
                  return (
                    <li key={order.id}>
                      <Link
                        to={'/dashboard/work-orders/' + order.id}
                        className="flex min-h-12 items-center gap-3 px-3 py-2 text-sm transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:px-4"
                      >
                        <span className="min-w-0 flex-1 md:grid md:grid-cols-2 md:gap-3">
                          <span className="block wrap-anywhere font-medium md:truncate">{order.title}</span>
                          <span className="block truncate text-xs text-muted-foreground md:text-sm">
                            {order.equipmentName || order.equipment?.name || 'Work order'}
                          </span>
                        </span>
                        <span className="hidden w-36 truncate text-muted-foreground lg:block">
                          {assignment.id ? assignment.name || 'Assigned' : 'Unassigned'}
                        </span>
                        <span className="text-right text-xs font-medium sm:w-28">
                          {formatStatus(order.status)}
                          {late && <span className="block text-destructive">Overdue</span>}
                        </span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <GoogleReviewPrompt key={currentOrganization.id} />
          <DashboardGrid activeWidgets={costSafeWidgets} />
        </div>
      </div>

      <WidgetManager
        open={managerOpen && !syncError && !syncPending}
        onOpenChange={setManagerOpen}
        activeWidgetIds={costSafeWidgets}
        onSave={handleReorderSave}
        onOpenCatalog={() => setCatalogOpen(true)}
      />

      <WidgetCatalog
        open={catalogOpen && !syncError && !syncPending}
        onOpenChange={setCatalogOpen}
        activeWidgetIds={costSafeWidgets}
        onAddWidget={addWidget}
        onRemoveWidget={removeWidget}
      />
    </Page>
  );
};

export default Dashboard;
