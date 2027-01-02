import { setCookieConsentDecision, setPreferenceLocalStorage } from '@/lib/cookieConsent';
import { WORK_ORDERS_VIEW_MODE_KEY } from '@/features/work-orders/calendar/url';
import { useLocation } from 'react-router-dom';
import React from 'react';
import { render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react';
import { render } from '@vitest-harness/utils/test-utils';
import { TestProviders } from '@vitest-harness/utils/TestProviders';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { MergedWorkOrder } from '@/features/work-orders/types/offlineMergedWorkOrder';
import type { WorkOrder } from '@/features/work-orders/types/workOrder';
import { createWorkOrderFixture } from '@/features/work-orders/utils/createWorkOrderFixture';
import WorkOrders from '@/features/work-orders/pages/WorkOrders';
import { usePaymentQueue } from '@/features/work-orders/hooks/usePaymentFollowUp';
import { useOfficeQueue } from '@/features/work-orders/hooks/useOfficeReview';
import { useWorkPlanningQueue } from '@/features/work-orders/hooks/useWorkPlanningQueue';
import { useWorkFollowUpQueue } from '@/features/work-orders/hooks/useWorkFollowUpQueue';
import { personas } from '@vitest-harness/fixtures/personas';
import { workOrders as woFixtures, organizations } from '@vitest-harness/fixtures/entities';
import * as useTeamBasedWorkOrdersModule from '@/features/teams/hooks/useTeamBasedWorkOrders';
import '@/contexts/OrganizationContext';
import * as useWorkOrderFilteringModule from '@/features/work-orders/hooks/useWorkOrderFiltering';
import type { QuickFilterPreset } from '@/features/work-orders/hooks/useWorkOrderFilters';
import * as useMobileModule from '@/hooks/use-mobile';

// ============================================
// Mocks
// ============================================

const access = vi.hoisted(() => ({ canCreate: true }));
vi.mock('@/hooks/useUnifiedPermissions', () => ({
  useUnifiedPermissions: () => ({
    hasRole: () => false,
    workOrders: { canCreateAny: access.canCreate, getPermissions: () => ({ canEdit: false }) },
  }),
}));

vi.mock('@/features/work-orders/hooks/usePaymentFollowUp', () => ({
  PAYMENT_PAGE_SIZE: 5,
  usePaymentQueue: vi.fn(),
}));

vi.mock('@/features/work-orders/hooks/useOfficeReview', () => ({
  OFFICE_PAGE_SIZE: 5,
  useOfficeQueue: vi.fn(),
}));

vi.mock('@/features/work-orders/hooks/useWorkPlanningQueue', () => ({
  PLANNING_PAGE_SIZE: 5,
  useWorkPlanningQueue: vi.fn(),
}));

vi.mock('@/features/work-orders/hooks/useWorkFollowUpQueue', () => ({
  FOLLOW_UP_PAGE_SIZE: 5,
  useWorkFollowUpQueue: vi.fn(),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: vi.fn(() => ({
    user: { id: 'user-1', email: 'test@test.com' },
    session: { user: { id: 'user-1' } },
    isLoading: false,
    signUp: vi.fn(),
    signIn: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOut: vi.fn()
  }))
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: vi.fn(() => ({
    currentOrganization: {
      id: organizations.acme.id,
      name: organizations.acme.name,
      userStatus: 'active',
      memberCount: organizations.acme.memberCount
    },
    isLoading: false
  }))
}));

vi.mock('@/contexts/useUser', () => ({
  useUser: vi.fn(() => ({
    currentUser: { id: personas.technician.id, email: personas.technician.email, name: personas.technician.name },
    isLoading: false,
    setCurrentUser: vi.fn()
  })),
}));

vi.mock('@/contexts/UserContext', () => ({
  UserProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));

const calendar = vi.hoisted(() => ({ rows: [] as MergedWorkOrder[] }));
vi.mock('@/features/teams/hooks/useTeamBasedWorkOrders', () => ({
  useTeamBasedWorkOrders: vi.fn(() => ({
    data: calendar.rows,
    isLoading: false,
    error: null
  })),
  useTeamBasedAccess: vi.fn(() => ({
    userTeamIds: ['team-1'],
    hasTeamAccess: true,
    isManager: false,
    isLoading: false
  }))
}));

vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: vi.fn(() => false)
}));

vi.mock('@/features/teams/hooks/useTeamManagement', () => ({
  useTeams: vi.fn(() => ({
    data: [{ id: 'team-1', name: 'Test Team' }],
    isLoading: false,
    error: null
  }))
}));

const teamPicker = vi.hoisted(() => ({
  selectedTeamId: null as string | null,
  selectedTeam: null,
  setSelectedTeamId: vi.fn(),
}));
vi.mock('@/hooks/useSelectedTeam', () => ({ useSelectedTeam: () => teamPicker }));

vi.mock('@/features/work-orders/hooks/useWorkOrderStatusUpdate', () => ({
  useWorkOrderStatusUpdate: vi.fn(() => ({
    mutateAsync: vi.fn(),
    isPending: false
  }))
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderAcceptance', () => ({
  useWorkOrderAcceptance: vi.fn(() => ({
    mutateAsync: vi.fn(),
    isPending: false
  }))
}));

vi.mock('@/features/work-orders/hooks/useBatchAssignUnassignedWorkOrders', () => ({
  useBatchAssignUnassignedWorkOrders: vi.fn(() => ({
    mutate: vi.fn(),
    isPending: false
  }))
}));

const { createWorkOrderFilteringMock } = vi.hoisted(() => ({
  createWorkOrderFilteringMock: (
    workOrders: WorkOrder[] = [],
    updateFilter = vi.fn(),
  ) => ({
    workOrders,
    totalFilteredCount: workOrders.length,
    totalAccessibleCount: workOrders.length,
    offlineCoverage: undefined,
    currentPage: 1,
    pageSize: 12,
    pageSizeOptions: [12, 24, 36, 48] as const,
    filters: {
      searchQuery: '',
      statusFilter: 'all',
      assigneeFilter: 'all',
      teamFilter: 'all',
      priorityFilter: 'all',
      dueDateFilter: 'all',
      invoiceFilter: 'all',
    },
    sortField: 'created' as const,
    sortDirection: 'desc' as const,
    activePresets: new Set<QuickFilterPreset>(),
    isLoading: false,
    isSearchUpdating: false,
    submitSearch: vi.fn(),
    listError: false,
    retryList: vi.fn(),
    hasActiveFilters: false,
    submittedSummary: undefined,
    submittedAcrossTeams: undefined,
    reviewSubmitted: vi.fn(),
    assignmentBatch: undefined,
    assignmentFailed: false,
    retryAssignmentBatch: vi.fn(),
    updateFilter,
    updateSort: vi.fn(),
    toggleQuickFilter: vi.fn(),
    clearAllFilters: vi.fn(),
    setCurrentPage: vi.fn(),
    setPageSize: vi.fn(),
    getActiveFilterCount: vi.fn(() => 0),
  }),
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderFiltering', () => ({
  useWorkOrderFiltering: vi.fn(() => createWorkOrderFilteringMock()),
}));

// Mock components
vi.mock('@/features/work-orders/components/AutoAssignmentBanner', () => ({
  AutoAssignmentBanner: () => <div data-testid="auto-assignment-banner">Auto Assignment Banner</div>
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderUpdate', () => ({
  useUpdateWorkOrder: vi.fn(() => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isPending: false,
  })),
}));

vi.mock('@/features/work-orders/components/WorkOrderFilters', () => ({
  WorkOrderFilters: ({ filters, onFilterChange, hideDueDateFilter, showSearchAndSort = true, rangeToggle, viewToggle }: {
    filters: { searchQuery: string };
    onFilterChange: (key: string, value: string) => void;
    hideDueDateFilter?: boolean;
    showSearchAndSort?: boolean;
    rangeToggle?: React.ReactNode;
    viewToggle?: React.ReactNode;
  }) => (
    <div data-testid="work-order-filters">
      {showSearchAndSort ? (
        <input
          placeholder="Search work orders..."
          value={filters.searchQuery}
          onChange={(e) => onFilterChange('searchQuery', e.target.value)}
        />
      ) : null}
      {!hideDueDateFilter && (
        <div data-testid="due-date-filter">
          <button onClick={() => onFilterChange('statusFilter', 'all')}>All statuses</button>
          <button onClick={() => onFilterChange('dueDateFilter', 'all')}>All dates</button>
        </div>
      )}
      {rangeToggle}
      {viewToggle}
    </div>
  )
}));

vi.mock('@/features/work-orders/calendar/WorkOrderCalendar', () => ({
  WorkOrderCalendar: ({ canCreate }: { canCreate: boolean }) =>
    <div data-testid="work-order-calendar" data-can-create={canCreate}>Calendar</div>,
}));

vi.mock('@/features/work-orders/components/WorkOrdersList', () => ({
  WorkOrdersList: ({ workOrders, onCreateClick }: {
    workOrders: WorkOrder[];
    hasActiveFilters: boolean;
    onCreateClick: () => void;
  }) => (
    <div data-testid="work-orders-list">
      {workOrders.length === 0 ? (
        <div>
          <p>No work orders found</p>
          <p>Get started by creating your first work order</p>
          <button onClick={onCreateClick}>Create Work Order</button>
        </div>
      ) : (
        workOrders.map((wo) => (
          <div key={wo.id}>{wo.title}</div>
        ))
      )}
    </div>
  )
}));

vi.mock('@/features/work-orders/components/WorkOrderForm', () => ({
  default: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
    open ? (
      <div data-testid="work-order-form">
        <button onClick={onClose}>Close Form</button>
      </div>
    ) : null
}));

// ============================================
// Helpers
// ============================================

function configureAccess(options: {
  hasTeamAccess: boolean;
  isManager: boolean;
  userTeamIds?: string[];
  isLoading?: boolean;
}) {
  vi.mocked(useTeamBasedWorkOrdersModule.useTeamBasedAccess).mockReturnValue({
    userTeamIds: options.userTeamIds ?? (options.hasTeamAccess ? ['team-maintenance'] : []),
    hasTeamAccess: options.hasTeamAccess,
    isManager: options.isManager,
    isLoading: options.isLoading ?? false
  });
}

function CurrentSearch() {
  return <output data-testid="current-search">{useLocation().search}</output>;
}

function renderAt(path: string) {
  return rtlRender(<WorkOrders />, {
    wrapper: ({ children }) => (
      <TestProviders initialEntries={[path]}>{children}<CurrentSearch /></TestProviders>
    ),
  });
}

function setWorkOrders(workOrders: WorkOrder[], extra?: { totalFilteredCount?: number }) {
  vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering).mockReturnValue(
    createWorkOrderFilteringMock(workOrders),
  );
  if (extra?.totalFilteredCount !== undefined) {
    vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering).mockReturnValue({
      ...createWorkOrderFilteringMock(workOrders),
      totalFilteredCount: extra.totalFilteredCount,
    });
  }
}

// ============================================
// Persona-Driven Tests
// ============================================

describe('WorkOrders Page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(usePaymentQueue).mockReturnValue({
      data: undefined, managedTeamsOnly: false, isError: false, isPending: false, refetch: vi.fn(),
    });
    vi.mocked(useOfficeQueue).mockReturnValue({
      data: undefined, managedTeamsOnly: false, isError: false, isPending: false, refetch: vi.fn(),
    });
    vi.mocked(useWorkPlanningQueue).mockReturnValue({
      data: undefined, managedTeamsOnly: false, isError: false, isPending: false, refetch: vi.fn(),
    });
    vi.mocked(useWorkFollowUpQueue).mockReturnValue({
      data: undefined, managedTeamsOnly: false, isError: false, isPending: false, refetch: vi.fn(), saveCheck: vi.fn(),
    });
    calendar.rows = [];
    teamPicker.selectedTeamId = null;
    vi.mocked(useMobileModule.useIsMobile).mockReturnValue(false);
    configureAccess({ hasTeamAccess: true, isManager: false, userTeamIds: ['team-maintenance'] });
  });

  it('opens planning and follow-ups on mobile without changing the selected team or filtered work orders', () => {
    vi.mocked(useMobileModule.useIsMobile).mockReturnValue(true);
    teamPicker.selectedTeamId = 'team-field';
    const normalList = createWorkOrderFilteringMock();
    vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering).mockReturnValue(normalList);
    vi.mocked(useWorkPlanningQueue).mockReturnValue({
      data: { total: 1, starts: 0, rows: [{
        assignee_name: null, in_shop_since: null, start_check_at: null,
        id: 'job', title: 'Hydraulic leak', equipment_name: 'Loader', has_pm: false, created_date: '2026-01-01T00:00:00Z',
        assignee_id: null, scheduled_for: null, in_shop: false, visit_passed: false,
      }] },
      managedTeamsOnly: true, isError: false, isPending: false, refetch: vi.fn(),
    });
    vi.mocked(useWorkFollowUpQueue).mockReturnValue({
      data: { total: 1, due: 1, rows: [{
        id: 'held', title: 'Waiting on valve', equipment_name: 'Forklift', has_pm: false, assignee_id: null,
        on_hold: true, progress_review: false, parts_state: 'part_ordered', since_at: '2026-01-02T00:00:00Z', since_estimated: false,
        next_check_at: null, needs_check: true, follow_up_key: 'original',
      }] },
      managedTeamsOnly: true, isError: false, isPending: false, refetch: vi.fn(), saveCheck: vi.fn(),
    });
    renderAt('/dashboard/work-orders?view=list&status=completed');
    normalList.updateFilter.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Review planning' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review follow-ups' }));
    expect(screen.getByRole('link', { name: 'Waiting on valve' })).toHaveAttribute('href', '/dashboard/work-orders/held');
    expect(useWorkFollowUpQueue).toHaveBeenCalledWith(1, false);
    expect(screen.getByRole('link', { name: 'Hydraulic leak' })).toHaveAttribute('href', '/dashboard/work-orders/job');
    expect(useOfficeQueue).toHaveBeenCalledWith(1, false);
    expect(usePaymentQueue).toHaveBeenCalledWith(1, false);
    expect(useWorkPlanningQueue).toHaveBeenCalledWith(1, false);
    expect(screen.getByTestId('current-search')).toHaveTextContent('view=list&status=completed');
    expect(teamPicker.setSelectedTeamId).not.toHaveBeenCalled();
    expect(normalList.updateFilter).not.toHaveBeenCalled();
    expect(normalList.reviewSubmitted).not.toHaveBeenCalled();
    expect(normalList.clearAllFilters).not.toHaveBeenCalled();
    expect(normalList.setCurrentPage).not.toHaveBeenCalled();
  });

  // --------------------------------------------------------
  // Bob Admin — sees all work orders org-wide
  // --------------------------------------------------------
  describe('as Bob Admin viewing all work orders', () => {
    beforeEach(() => {
      configureAccess({ hasTeamAccess: true, isManager: true, userTeamIds: [] });
    });

    it('shows the "Admin" badge indicating org-wide access', () => {
      render(<WorkOrders />);
      const adminBadges = screen.getAllByText('Admin');
      expect(adminBadges.length).toBeGreaterThan(0);
    });

    it('does not show a work-order count subtitle', () => {
      render(<WorkOrders />);
      expect(screen.queryByText(/showing all \d+ work orders/i)).not.toBeInTheDocument();
    });

    it('displays the create work order button', () => {
      render(<WorkOrders />);
      expect(screen.getByTestId('create-work-order-button')).toHaveTextContent('Create Work Order');
    });

    it('shows work orders when data is loaded', () => {
      const mockWOs: WorkOrder[] = [
        createWorkOrderFixture({
          id: woFixtures.assigned.id,
          title: woFixtures.assigned.title,
          description: woFixtures.assigned.description,
          equipment_id: woFixtures.assigned.equipment_id,
          organization_id: woFixtures.assigned.organization_id,
          status: woFixtures.assigned.status,
          priority: woFixtures.assigned.priority,
          created_date: woFixtures.assigned.created_date,
        }),
        createWorkOrderFixture({
          id: woFixtures.inProgress.id,
          title: woFixtures.inProgress.title,
          description: woFixtures.inProgress.description,
          equipment_id: woFixtures.inProgress.equipment_id,
          organization_id: woFixtures.inProgress.organization_id,
          status: woFixtures.inProgress.status,
          priority: woFixtures.inProgress.priority,
          created_date: woFixtures.inProgress.created_date,
        }),
      ];

      setWorkOrders(mockWOs);
      render(<WorkOrders />);
      expect(screen.getByText(woFixtures.assigned.title)).toBeInTheDocument();
      expect(screen.getByText(woFixtures.inProgress.title)).toBeInTheDocument();
    });
  });

  // --------------------------------------------------------
  // Dave Technician — sees team-scoped work orders
  // --------------------------------------------------------
  describe('as Dave Technician viewing team work orders', () => {
    beforeEach(() => {
      configureAccess({
        hasTeamAccess: true,
        isManager: false,
        userTeamIds: [personas.technician.teamMemberships[0].teamId]
      });
    });

    it('omits the create button for a viewer', () => {
      access.canCreate = false;
      try {
        render(<WorkOrders />);
        expect(screen.queryByTestId('create-work-order-button')).toBeNull();
      } finally {
        access.canCreate = true;
      }
    });

    it('shows a one-team access badge', () => {
      render(<WorkOrders />);
      expect(screen.getByText(/1 team$/i)).toBeInTheDocument();
    });

    it('does NOT show the Admin badge', () => {
      render(<WorkOrders />);
      expect(screen.queryByText('Admin')).not.toBeInTheDocument();
    });

    it('can create a new work order', async () => {
      render(<WorkOrders />);
      const createButtons = screen.getAllByText(/create/i);
      fireEvent.click(createButtons[0]);
      await waitFor(() => {
        expect(screen.getByTestId('work-order-form')).toBeInTheDocument();
      });
    });

    it('opens the create form from the mobile create action', async () => {
      vi.mocked(useMobileModule.useIsMobile).mockReturnValue(true);

      render(<WorkOrders />);
      fireEvent.click(screen.getByTestId('create-work-order-button'));

      await waitFor(() => {
        expect(screen.getByTestId('work-order-form')).toBeInTheDocument();
      });
    });

    it('can close the work order form', async () => {
      render(<WorkOrders />);
      const createButtons = screen.getAllByText(/create/i);
      fireEvent.click(createButtons[0]);
      await waitFor(() => {
        expect(screen.getByTestId('work-order-form')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByText('Close Form'));
      await waitFor(() => {
        expect(screen.queryByTestId('work-order-form')).not.toBeInTheDocument();
      });
    });

    it('distinguishes missing offline data and partial matches from an online empty result', () => {
      const filters = createWorkOrderFilteringMock();
      const filtering = vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering);
      filtering.mockReturnValue({ ...filters, offlineCoverage: 'unavailable' });
      const { rerender } = render(<WorkOrders />);
      expect(screen.getByText(/work orders aren.t available offline yet/i)).toBeInTheDocument();
      expect(screen.queryByText('No work orders found')).not.toBeInTheDocument();

      filtering.mockReturnValue({ ...filters, offlineCoverage: 'partial' });
      rerender(<WorkOrders />);
      expect(screen.getByText(/no matches in available offline records/i)).toBeInTheDocument();
      expect(screen.queryByText('No work orders found')).not.toBeInTheDocument();

      filtering.mockReturnValue({ ...createWorkOrderFilteringMock([createWorkOrderFixture()]), offlineCoverage: 'partial' });
      rerender(<WorkOrders />);
      expect(screen.getByText(/showing available work orders/i)).toBeInTheDocument();
      expect(screen.getByTestId('work-orders-list')).toBeInTheDocument();

      filtering.mockReturnValue(filters);
      rerender(<WorkOrders />);
      expect(screen.getByText('No work orders found')).toBeInTheDocument();
    });

    it('retries an assignment count failure independently of list results', () => {
      const filters = createWorkOrderFilteringMock();
      vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering).mockReturnValue({ ...filters, assignmentFailed: true });
      render(<WorkOrders />);
      fireEvent.click(screen.getByRole('button', { name: 'Retry assignment check' }));
      expect(filters.retryAssignmentBatch).toHaveBeenCalledOnce();
      expect(filters.retryList).not.toHaveBeenCalled();
    });

    it('suppresses empty results during a search and offers retry on failure', () => {
      const filters = createWorkOrderFilteringMock();
      const filtering = vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering);
      filtering.mockReturnValue({ ...filters, isSearchUpdating: true });
      const { rerender } = render(<WorkOrders />);
      expect(screen.queryByText('No work orders found')).not.toBeInTheDocument();
      expect(screen.getByPlaceholderText(/search work orders/i)).toBeEnabled();

      filtering.mockReturnValue({ ...filters, listError: true });
      rerender(<WorkOrders />);
      fireEvent.click(screen.getByRole('button', { name: 'Retry work orders' }));
      expect(filters.retryList).toHaveBeenCalledOnce();
      filtering.mockReturnValue(filters);
      rerender(<WorkOrders />);
      expect(screen.getByText('No work orders found')).toBeInTheDocument();
    });

    it('responds to search input', () => {
      const mockUpdateFilter = vi.fn();
      vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering).mockReturnValue(
        createWorkOrderFilteringMock([], mockUpdateFilter),
      );

      render(<WorkOrders />);
      fireEvent.change(screen.getByPlaceholderText(/search work orders/i), { target: { value: 'hydraulic' } });
      expect(mockUpdateFilter).toHaveBeenCalledWith('searchQuery', 'hydraulic');
    });
  });

  // --------------------------------------------------------
  // Eve MultiTeamTechnician — sees work orders from 2 teams
  // --------------------------------------------------------
  describe('as Eve (multi-team technician) viewing cross-team work orders', () => {
    beforeEach(() => {
      configureAccess({
        hasTeamAccess: true,
        isManager: false,
        userTeamIds: personas.multiTeamTechnician.teamMemberships.map(tm => tm.teamId)
      });
    });

    it('shows team count for 2 teams', () => {
      render(<WorkOrders />);
      expect(screen.getByText(/2 teams/i)).toBeInTheDocument();
    });
  });

  // --------------------------------------------------------
  // Frank (read-only member) — no team assignments
  // --------------------------------------------------------
  describe('as Frank (read-only member with no teams)', () => {
    beforeEach(() => {
      configureAccess({ hasTeamAccess: false, isManager: false, userTeamIds: [] });
    });

    it('shows "no team assignments" message', () => {
      render(<WorkOrders />);
      expect(screen.getByText(/ask an organization admin to add you to a team/i)).toBeInTheDocument();
      expect(screen.queryByTestId('create-work-order-button')).toBeNull();
      expect(screen.getByRole('button', { name: 'View my access' })).toBeInTheDocument();
    });
  });

  // --------------------------------------------------------
  // Loading state
  // --------------------------------------------------------
  describe('while team access is loading', () => {
    beforeEach(() => {
      configureAccess({ hasTeamAccess: false, isManager: false, isLoading: true });
    });

    it('shows loading state with description', () => {
      render(<WorkOrders />);
      expect(screen.getByText(/loading team-based work orders/i)).toBeInTheDocument();
    });
  });

  describe('server-paged list', () => {
    it('shows ListPaginationFooter when the filtered total is above a page', () => {
      const many = Array.from({ length: 12 }, (_, index) => createWorkOrderFixture({
        id: `wo-${index}`,
        title: `Work order ${index}`,
        description: '',
        equipment_id: 'eq-1',
        organization_id: organizations.acme.id,
        status: 'submitted',
        priority: 'medium',
        created_date: '2026-01-01T00:00:00Z',
      }));
      setWorkOrders(many, { totalFilteredCount: 37 });

      render(<WorkOrders />);

      expect(screen.getByTestId('list-pagination-footer')).toBeInTheDocument();
      expect(screen.getByText(/of 37 work orders/i)).toBeInTheDocument();
    });
  });

  describe('list and calendar chrome', () => {
    it.each(['field', 'revoked'])('keeps my visits across teams separate from the filtered %s calendar', selectedTeam => {
      vi.mocked(useMobileModule.useIsMobile).mockReturnValue(true);
      teamPicker.selectedTeamId = selectedTeam;
      configureAccess({ hasTeamAccess: true, isManager: false, userTeamIds: ['field', 'shop'] });
      const filters = createWorkOrderFilteringMock();
      filters.filters.priorityFilter = 'high';
      vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering).mockReturnValue(filters);
      const visit = (id: string, teamId: string, overrides: Partial<WorkOrder> = {}) => createWorkOrderFixture({
        id, title: id, organization_id: organizations.acme.id, assignee_id: personas.technician.id,
        teamId, status: 'assigned', priority: 'high',
        visitPlan: { kind: 'scheduled', at: new Date(2027, 0, 1, 11).toISOString() },
        ...overrides,
      });
      calendar.rows = [
        visit('Field repair', 'field'),
        visit('Other team', 'shop'),
        visit('Low priority', 'field', { priority: 'low' }),
        visit('Other technician', 'shop', { assignee_id: 'other-user' }),
        visit('Lost membership', 'revoked'),
        visit('Other shop', 'field', { organization_id: 'other-shop' }),
        { ...visit('Other account', 'field', { created_by: 'another-user' }), _isPendingSync: true },
      ];
      renderAt('/dashboard/work-orders?view=calendar&date=2027-01-01&range=day&priority=high');
      expect(useTeamBasedWorkOrdersModule.useTeamBasedWorkOrders).toHaveBeenCalledWith({}, { enabled: true, selectedTeamId: null });
      const agenda = screen.getByTestId('work-order-agenda');
      if (selectedTeam === 'field') expect(agenda).toHaveTextContent('Field repair');
      else expect(agenda).toHaveTextContent('No work orders for this date.');
      expect(agenda).not.toHaveTextContent(/Other team|Low priority|Other technician|Lost membership|Other shop|Other account/);
      fireEvent.click(screen.getByText('Assigned to you · All your teams'));
      expect(screen.getByRole('link', { name: /Other team/ })).toHaveAttribute('href', '/dashboard/work-orders/Other team');
      expect(screen.getByRole('link', { name: /Low priority/ })).toBeVisible();
      expect(screen.queryByText(/Other technician|Lost membership|Other shop|Other account/)).toBeNull();
      expect(teamPicker.setSelectedTeamId).not.toHaveBeenCalled();
    });

    it('shows the desktop view toggle', () => {
      render(<WorkOrders />);
      expect(screen.getByRole('radiogroup', { name: 'Work orders view' })).toBeInTheDocument();
    });

    it('shows the view toggle on phones', async () => {
      vi.mocked(useMobileModule.useIsMobile).mockReturnValue(true);
      renderAt('/dashboard/work-orders?view=calendar');
      expect(screen.getByRole('radiogroup', { name: 'Work orders view' })).toBeInTheDocument();
      // wait for the lazy loaded agenda or it's synchronous? It's synchronous.
      // let's just find the Agenda text or class since we didn't add a test id
      expect(screen.getByText('Today')).toBeInTheDocument();
      expect(screen.queryByTestId('work-orders-list')).not.toBeInTheDocument();
    });

    it.each([true, false])('opens the submitted queue from the calendar (mobile %s)', async (mobile) => {
      vi.mocked(useMobileModule.useIsMobile).mockReturnValue(mobile);
      const filters = createWorkOrderFilteringMock();
      vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering).mockReturnValue({
        ...filters, submittedSummary: { counts: { total: 32, pm: 3 }, managedTeamsOnly: true },
      });
      renderAt('/dashboard/work-orders?view=calendar&date=2027-01-01&range=week&status=completed&team=all');
      expect(screen.getByText('32 submitted requests')).toHaveTextContent('3 PM');
      const action = screen.getByRole('button', { name: 'Review submitted' });
      expect(action).toHaveAccessibleDescription(/Teams you manage/);
      fireEvent.click(action);
      expect(filters.reviewSubmitted).toHaveBeenCalledOnce();
      const params = new URLSearchParams(screen.getByTestId('current-search').textContent ?? '');
      expect(params.get('view')).toBe('list');
      expect(params.get('status')).toBe('submitted');
      expect(params.get('team')).toBe('all');
      expect(params.has('range')).toBe(false);
      expect(params.has('date')).toBe(false);
      expect(screen.getByTestId('work-orders-list')).toBeVisible();
      expect(screen.getByRole('region', { name: 'Work order results' })).toHaveFocus();
    });

    it('allows review without a false zero when the submitted count fails', () => {
      vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering).mockReturnValue({
        ...createWorkOrderFilteringMock(), submittedSummary: { counts: undefined, managedTeamsOnly: false },
      });
      render(<WorkOrders />);
      expect(screen.getByText('Could not count submitted requests.')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Review submitted' })).toBeEnabled();
    });

    it.each([true, false])('requires an explicit switch to a wider submitted queue (managed only %s)', managedTeamsOnly => {
      teamPicker.selectedTeamId = 'team-1';
      vi.mocked(useMobileModule.useIsMobile).mockReturnValue(managedTeamsOnly);
      const filters = createWorkOrderFilteringMock();
      vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering).mockReturnValue({
        ...filters, sortDirection: 'asc',
        submittedSummary: { counts: { total: 1, pm: 0 }, managedTeamsOnly },
        submittedAcrossTeams: { counts: { total: 3, pm: 1 }, managedTeamsOnly, outside: 2 },
      });
      renderAt('/dashboard/work-orders?view=calendar&date=2027-01-01&range=week&status=completed');
      expect(teamPicker.setSelectedTeamId).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Review submitted' })).toHaveAccessibleDescription(/Selected team/);
      expect(screen.getByText('1 submitted request')).toHaveTextContent('0 PM');
      expect(screen.getByText('3 submitted requests')).toHaveTextContent('1 PM');
      const action = screen.getByRole('button', { name: managedTeamsOnly ? 'Review managed teams' : 'Review all teams' });
      expect(action).toHaveAccessibleDescription(managedTeamsOnly ? /Teams you manage/ : /including equipment without a team/);
      expect(action).toHaveAccessibleDescription(/2 outside this selection.*Switch to All teams/);
      fireEvent.click(action);
      expect(teamPicker.setSelectedTeamId).toHaveBeenCalledExactlyOnceWith(null);
      expect(filters.reviewSubmitted).toHaveBeenCalledOnce();
      const params = new URLSearchParams(screen.getByTestId('current-search').textContent ?? '');
      expect(Object.fromEntries(params)).toEqual({
        team: 'all', view: 'list', status: 'submitted', review: 'submitted', sort: 'created:asc',
      });
      expect(screen.getByRole('region', { name: 'Work order results' })).toHaveFocus();
    });

    it('keeps the selected review separate when an all-team count is unavailable', () => {
      teamPicker.selectedTeamId = 'team-1';
      const filters = createWorkOrderFilteringMock();
      vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering).mockReturnValue({
        ...filters, submittedSummary: { counts: { total: 2, pm: undefined }, managedTeamsOnly: false },
        submittedAcrossTeams: { counts: undefined, managedTeamsOnly: false, outside: undefined },
      });
      renderAt('/dashboard/work-orders');
      expect(screen.getByText('2 submitted requests')).toHaveTextContent('PM count unavailable');
      expect(screen.getByRole('button', { name: 'Review all teams' })).toHaveAccessibleDescription(/Could not count/);
      expect(screen.queryByText(/outside this selection/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Review submitted' }));
      expect(teamPicker.setSelectedTeamId).not.toHaveBeenCalled();
      expect(filters.reviewSubmitted).toHaveBeenCalledOnce();
    });

    it('opens the Dashboard review link across teams over a saved calendar and previously selected team', () => {
      teamPicker.selectedTeamId = 'team-1';
      setCookieConsentDecision('accepted');
      setPreferenceLocalStorage(WORK_ORDERS_VIEW_MODE_KEY, 'calendar');
      try {
        const filters = createWorkOrderFilteringMock();
        const filtering = vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering);
        const path = '/dashboard/work-orders?team=all&view=list&status=submitted&review=submitted&sort=created:asc';
        const params = () => new URLSearchParams(screen.getByTestId('current-search').textContent ?? '');
        const expected = { team: 'all', view: 'list', status: 'submitted', review: 'submitted', sort: 'created:asc' };

        // The first render still holds the default descending sort. It must
        // never write that default over the inbound link, even for one render.
        filtering.mockReturnValue(filters);
        const first = renderAt(path);
        expect(Object.fromEntries(params())).toEqual(expected);
        expect(teamPicker.setSelectedTeamId).toHaveBeenCalledExactlyOnceWith(null);
        expect(filters.updateFilter).toHaveBeenCalledWith('statusFilter', 'submitted');
        expect(filters.updateSort).toHaveBeenCalledWith('created', 'asc');
        const applied = {
          ...filters, sortDirection: 'asc' as const, filters: { ...filters.filters, statusFilter: 'submitted' },
          getActiveFilterCount: () => 1,
        };
        filtering.mockReturnValue(applied);
        first.rerender(<WorkOrders />);
        expect(screen.getByRole('region', { name: 'Submitted requests' })).toBeVisible();
        expect(screen.queryByTestId('work-order-calendar')).toBeNull();
        expect(localStorage.getItem(WORK_ORDERS_VIEW_MODE_KEY)).toBe('calendar');

        const saved = '/dashboard/work-orders?' + params();
        first.unmount();
        filtering.mockReturnValue(filters);
        const reload = renderAt(saved);
        expect(Object.fromEntries(params())).toEqual(expected);
        expect(filters.updateSort).toHaveBeenCalledTimes(2);
        filtering.mockReturnValue(applied);
        reload.rerender(<WorkOrders />);
        filtering.mockReturnValue({ ...applied, sortDirection: 'desc' });
        reload.rerender(<WorkOrders />);
        expect(params().has('sort')).toBe(false);
      } finally {
        localStorage.clear();
      }
    });

    it('rejects a malformed URL sort without blocking later interactive sorting', () => {
      const filters = createWorkOrderFilteringMock();
      const filtering = vi.mocked(useWorkOrderFilteringModule.useWorkOrderFiltering);
      filtering.mockReturnValue(filters);
      const page = renderAt('/dashboard/work-orders?sort=created:asc:extra');
      expect(filters.updateSort).not.toHaveBeenCalled();
      filtering.mockReturnValue({ ...filters, sortDirection: 'asc' });
      page.rerender(<WorkOrders />);
      const params = new URLSearchParams(screen.getByTestId('current-search').textContent ?? '');
      expect(params.get('sort')).toBe('created:asc');
    });

    it('keeps the calendar read-only for a viewer', async () => {
      access.canCreate = false;
      try {
        renderAt('/dashboard/work-orders?view=calendar');
        expect(await screen.findByTestId('work-order-calendar')).toHaveAttribute('data-can-create', 'false');
      } finally {
        access.canCreate = true;
      }
    });

    it('does not restore cleared deep-link filters on refresh', () => {
      renderAt('/dashboard/work-orders?date=overdue&status=submitted&team=all');
      fireEvent.click(screen.getByText('All statuses'));
      fireEvent.click(screen.getByText('All dates'));
      const params = new URLSearchParams(screen.getByTestId('current-search').textContent ?? '');
      expect(params.has('status')).toBe(false);
      expect(params.has('date')).toBe(false);
      expect(params.get('team')).toBe('all');
    });

    it('hides the due-date bucket in calendar mode', async () => {
      renderAt('/dashboard/work-orders?view=calendar');
      expect(await screen.findByTestId('work-order-calendar')).toBeInTheDocument();
      expect(screen.queryByTestId('due-date-filter')).not.toBeInTheDocument();
    });

    it('moves calendar range into the toolbar and hides search', async () => {
      renderAt('/dashboard/work-orders?view=calendar');
      expect(await screen.findByTestId('work-order-calendar')).toBeInTheDocument();
      expect(screen.getByRole('radiogroup', { name: 'Calendar range' })).toBeInTheDocument();
      expect(screen.queryByPlaceholderText('Search work orders...')).not.toBeInTheDocument();
    });

    it('keeps date=overdue on the list with the due-date filter visible', () => {
      renderAt('/dashboard/work-orders?date=overdue&view=calendar');
      expect(screen.getByTestId('work-orders-list')).toBeInTheDocument();
      expect(screen.queryByTestId('work-order-calendar')).not.toBeInTheDocument();
      expect(screen.getByTestId('due-date-filter')).toBeInTheDocument();
    });
  });
});
