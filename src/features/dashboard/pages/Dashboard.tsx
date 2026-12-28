import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { Settings2, RotateCcw, AlertTriangle, RefreshCw, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { formatStatus, isOverdue } from '@/features/work-orders/utils/workOrderHelpers';
import { resolveWorkOrderAssignment } from '@/features/work-orders/utils/resolveWorkOrderAssignment';
import { useOrganization } from '@/contexts/OrganizationContext';
import {
  useTeamBasedDashboardAccess,
  useTeamBasedDashboardStats,
  useTeamBasedEquipment,
  useTeamBasedRecentWorkOrders,
} from '@/features/teams/hooks/useTeamBasedDashboard';
import { useOrgEquipmentPMStatuses } from '@/features/equipment/hooks/useEquipmentPMStatus';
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
import { UNASSIGNED_TEAM_ID } from '@/contexts/selected-team-context';
import { useWorkOrderPermissionLevels } from '@/features/work-orders/hooks/useWorkOrderPermissionLevels';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import MobileDashboardHero from '@/features/dashboard/components/MobileDashboardHero';
import { useCanViewWorkOrderCosts } from '@/features/work-orders/hooks/useCanViewWorkOrderCosts';
import {
  filterWidgetsForCostVisibility,
} from '@/features/dashboard/registry/widgetRegistry';
import { prioritizeWorkOrdersForDashboard } from '@/features/dashboard/utils/prioritizeWorkOrdersForDashboard';
import type { WorkOrder } from '@/features/work-orders/types/workOrder';

type DashboardRoleBucket = 'technician_requestor' | 'manager_admin' | 'viewer';

const Dashboard = () => {
  useDocumentTitle('Dashboard');
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const { currentOrganization, isLoading: orgLoading } = useOrganization();
  const { toast } = useToast();
  const organizationId = currentOrganization?.id;
  const { hasTeamAccess, isLoading: accessLoading } = useTeamBasedDashboardAccess();
  const { selectedTeamId, selectedTeam } = useSelectedTeam();
  const { isManager, isTechnician } = useWorkOrderPermissionLevels();
  const { teamMemberships } = useTeamMembership();
  const canViewWorkOrderCosts = useCanViewWorkOrderCosts();

  const {
    activeWidgets,
    isLoading: layoutLoading,
    updateWidgetOrder,
    addWidget,
    removeWidget,
    resetToDefault,
  } = useDashboardLayout(organizationId);
  const queryClient = useQueryClient();
  const equipmentQuery = useTeamBasedEquipment(organizationId);
  const scopedEquipment = equipmentQuery.data;
  const { data: dashboardStats, dataUpdatedAt } = useTeamBasedDashboardStats(organizationId);
  const pmQuery = useOrgEquipmentPMStatuses(organizationId);
  const pmStatuses = pmQuery.data;
  const { data: recentWorkOrders = [] } = useTeamBasedRecentWorkOrders(organizationId);

  const roleBucket: DashboardRoleBucket = useMemo(() => {
    if (isManager) return 'manager_admin';
    const managesTeam = teamMemberships.some((m) => m.role === 'manager');
    if (managesTeam) return 'manager_admin';
    const onlyViewer =
      teamMemberships.length > 0 && teamMemberships.every((m) => m.role === 'viewer');
    if (onlyViewer) return 'viewer';
    if (isTechnician) return 'technician_requestor';
    return 'technician_requestor';
  }, [isManager, isTechnician, teamMemberships]);

  const selectedTeamLabel = useMemo(() => {
    if (!selectedTeamId) return 'All teams';
    if (selectedTeamId === UNASSIGNED_TEAM_ID) return 'Unassigned';
    return selectedTeam?.team_name ?? 'Selected team';
  }, [selectedTeamId, selectedTeam]);

  const overdueCount = dashboardStats?.overdueWorkOrders ?? 0;
  const overdueMachines = useMemo(() => {
    const ids = new Set(pmStatuses?.filter(s => s.is_overdue).map(s => s.equipment_id));
    return (scopedEquipment ?? []).filter(machine => ids.has(machine.id));
  }, [pmStatuses, scopedEquipment]);
  const needsAttentionCount =
    (dashboardStats?.maintenanceEquipment ?? 0) + (dashboardStats?.inactiveEquipment ?? 0);

  const focus = useMemo(() => {
    const rows = recentWorkOrders as WorkOrder[];
    const open = rows.filter(order => order.status !== 'completed' && order.status !== 'cancelled');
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
      orders: prioritizeWorkOrdersForDashboard(personal.length ? personal : open, isMobile ? 3 : 5),
    };
  }, [isMobile, isTechnician, recentWorkOrders, roleBucket, user?.id]);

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
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      if (!organizationId) return;
      await queryClient.refetchQueries({
        type: 'active',
        predicate: ({ queryKey }) =>
          (queryKey[1] === organizationId && /^(dashboard-|team-based-|team-fleet-)/.test(String(queryKey[0]))) ||
          (queryKey[0] === 'pm-status' && queryKey[1] === 'org' && queryKey[2] === organizationId),
      });
    } finally {
      setIsRefreshing(false);
    }
  }, [organizationId, queryClient]);

  const handleReorderSave = useCallback(
    (newOrder: string[]) => {
      updateWidgetOrder(newOrder);
    },
    [updateWidgetOrder]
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
          title="Dashboard"
          description="Select an organization to view your dashboard."
        />
      </Page>
    );
  }

  if (!isLoading && !hasTeamAccess) {
    return (
      <Page maxWidth="full" padding="responsive">
        <PageHeader
          title="Dashboard"
          description={`Welcome to ${currentOrganization.name}`}
        />
        <PaperworkLink org={currentOrganization.id} />
        <DashboardNoTeamsCard organizationName={currentOrganization.name} />
      </Page>
    );
  }

  if (isLoading) {
    return (
      <Page maxWidth="full" padding="responsive">
        {isMobile ? (
          <h1 className="sr-only">Dashboard</h1>
        ) : (
          <PageHeader title="Dashboard" description="Loading your fleet overview..." />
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
    <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
      {lastUpdatedText && (
        <span className="text-xs text-muted-foreground hidden md:inline mr-1">{lastUpdatedText}</span>
      )}
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        onClick={handleRefresh}
        disabled={isRefreshing}
        title="Refresh dashboard data"
      >
        <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
        <span className="sr-only">Refresh dashboard</span>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-8 w-8" title="Dashboard settings">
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
            <div className="min-w-0 flex-1 space-y-3">
              {isMobile ? (
                <>
                  <h1 className="sr-only">Dashboard</h1>
                  <div className="space-y-1">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Team scope</p>
                    <p className="text-sm text-foreground">{selectedTeamLabel}</p>
                    <p className="text-xs text-muted-foreground capitalize">
                      View:&nbsp;
                      {roleBucket === 'manager_admin'
                        ? 'Manager / admin analytics'
                        : roleBucket === 'viewer'
                          ? 'Viewer'
                          : 'Field / requestor'}
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <PageHeader title="Dashboard" />
                </>
              )}
            </div>
            {toolbar}
          </div>

          <div className="empty:hidden"><PaperworkLink org={currentOrganization.id} /></div>
          {!selectedTeamId && dashboardStats?.completedWorkOrders === 0 &&
            (currentOrganization.userRole === 'owner' || currentOrganization.userRole === 'admin') && (
              <FirstJob org={currentOrganization.id} equipmentCount={dashboardStats.totalEquipment}
                order={focus.orders[0]?.id} />
            )}
          <ProvisionedYardQuickBooksPrompt />

          {isMobile && <MobileDashboardHero />}
          {(equipmentQuery.isError || pmQuery.isError) && (
            <LoadError label="maintenance alerts" retry={() => {
              void equipmentQuery.refetch();
              void pmQuery.refetch();
            }} />
          )}
          {alerts}

          {focus.orders.length > 0 && (
            <section aria-label="Priority open work" className="overflow-hidden rounded-lg border bg-card">
              <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-3 md:px-4">
                <h2 className="text-sm font-semibold">{focus.title}</h2>
                <Button asChild variant="ghost" size="sm" className="-mr-2 gap-1">
                  <Link to="/dashboard/work-orders">All orders <ChevronRight aria-hidden /></Link>
                </Button>
              </div>
              <ul className="divide-y">
                {focus.orders.map(order => {
                  const assignment = resolveWorkOrderAssignment(order);
                  const late = isOverdue(order.due_date, order.status);
                  return (
                    <li key={order.id}>
                      <Link
                        to={'/dashboard/work-orders/' + order.id}
                        className="flex min-h-12 items-center gap-3 px-3 py-2 text-sm transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:px-4"
                      >
                        <span className="min-w-0 flex-1 md:grid md:grid-cols-2 md:gap-3">
                          <span className="block truncate font-medium">{order.title}</span>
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

          <DashboardGrid activeWidgets={costSafeWidgets} />
        </div>
      </div>

      <WidgetManager
        open={managerOpen}
        onOpenChange={setManagerOpen}
        activeWidgetIds={costSafeWidgets}
        onSave={handleReorderSave}
        onOpenCatalog={() => setCatalogOpen(true)}
      />

      <WidgetCatalog
        open={catalogOpen}
        onOpenChange={setCatalogOpen}
        activeWidgetIds={costSafeWidgets}
        onAddWidget={addWidget}
        onRemoveWidget={removeWidget}
      />
    </Page>
  );
};

export default Dashboard;
