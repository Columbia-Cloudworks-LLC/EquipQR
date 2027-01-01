import { fireEvent, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import React from 'react';
import { render, screen, waitFor } from '@vitest-harness/utils/test-utils';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { useSession } from '@/hooks/useSession';
import { useSelectedTeam } from '@/hooks/useSelectedTeam';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import Dashboard from '@/features/dashboard/pages/Dashboard';
import { usePaymentQueue } from '@/features/work-orders/hooks/usePaymentFollowUp';
import { useOfficeQueue } from '@/features/work-orders/hooks/useOfficeReview';
import { useWorkPlanningQueue } from '@/features/work-orders/hooks/useWorkPlanningQueue';
import { useWorkFollowUpQueue } from '@/features/work-orders/hooks/useWorkFollowUpQueue';

vi.mock('@/features/reviews/components/GoogleReviewPrompt', () => ({ GoogleReviewPrompt: () => null }));
import * as useSimpleOrganizationModule from '@/hooks/useSimpleOrganization';
import * as useTeamBasedDashboardModule from '@/features/teams/hooks/useTeamBasedDashboard';
import * as useDashboardLayoutModule from '@/features/dashboard/hooks/useDashboardLayout';
import * as useMobileModule from '@/hooks/use-mobile';
import { personas, type UserPersona } from '@vitest-harness/fixtures/personas';
import { createMockSessionForPersona, createMockSimpleOrgForPersona } from '@vitest-harness/utils/mock-provider-values';
import { getSubmittedRequestCounts } from '@/features/work-orders/services/workOrderListService';
import { organizations, equipment as eqFixtures, workOrders as woFixtures } from '@vitest-harness/fixtures/entities';

// Mock query result type for testing
// Note: Using 'any' here is acceptable for test mocks to avoid complex UseQueryResult typing
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockQueryResult = any;

// Mock all context dependencies first
vi.mock('@/features/work-orders/services/workOrderListService', () => ({
  getSubmittedRequestCounts: vi.fn(),
}));

vi.mock('@/hooks/useNotificationSettings', () => ({
  useNotificationSettings: () => ({ data: [{ team_id: 'team-maintenance', enabled: false, statuses: [] }] }),
  useRealTimeNotifications: () => ({ data: [] }),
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

vi.mock('@/hooks/useSession', () => ({
  useSession: vi.fn(() => ({
    sessionData: {
      organizations: [],
      currentOrganizationId: 'org-acme',
      teamMemberships: []
    },
    isLoading: false,
    error: null,
    refreshSession: vi.fn(),
    clearSession: vi.fn(),
    getCurrentOrganization: vi.fn(() => ({
      id: organizations.acme.id,
      name: organizations.acme.name,
      plan: 'premium',
      memberCount: organizations.acme.memberCount,
      maxMembers: organizations.acme.maxMembers,
      features: organizations.acme.features,
      userRole: 'admin',
      userStatus: 'active'
    })),
    switchOrganization: vi.fn(),
    hasTeamRole: vi.fn(() => false),
    hasTeamAccess: vi.fn(() => false),
    canManageTeam: vi.fn(() => false),
    getUserTeamIds: vi.fn(() => [])
  }))
}));

vi.mock('@/features/equipment/hooks/useEquipmentPMStatus', () => ({
  useDashboardPMStatuses: vi.fn(() => ({ data: [] })),
  useEquipmentPMStatus: vi.fn(() => ({ data: null, isLoading: false })),
}));

vi.mock('@/features/teams/hooks/useTeamMembership', () => ({
  useTeamMembership: vi.fn(() => ({
    teamMemberships: [],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    hasTeamRole: vi.fn(() => false),
    hasTeamAccess: vi.fn(() => false),
    canManageTeam: vi.fn(() => false),
    getUserTeamIds: vi.fn(() => [])
  }))
}));

vi.mock('@/hooks/useSimpleOrganization', () => ({
  useSimpleOrganization: vi.fn()
}));

vi.mock('@/features/teams/hooks/useTeamBasedDashboard', () => ({
  useTeamBasedDashboardStats: vi.fn(),
  useTeamBasedEquipment: vi.fn(),
  useTeamBasedRecentWorkOrders: vi.fn(),
  useTeamFleetEfficiency: vi.fn(),
  useTeamBasedDashboardAccess: vi.fn()
}));

vi.mock('@/features/dashboard/hooks/useDashboardLayout', () => ({
  useDashboardLayout: vi.fn()
}));

vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: vi.fn(() => false),
}));

vi.mock('@/hooks/useSelectedTeam', () => ({
  useSelectedTeam: vi.fn(() => ({
    selectedTeamId: null,
    selectedTeam: null,
    setSelectedTeamId: vi.fn(),
  })),
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderPermissionLevels', () => ({
  useWorkOrderPermissionLevels: vi.fn(() => ({
    isManager: false,
    isRequestor: true,
    isTechnician: true,
    canEdit: true,
    canDelete: false,
    canAssign: false,
    canChangeStatus: true,
    canAddNotes: true,
    canAddImages: true,
    getFormMode: vi.fn(() => 'manager' as const),
  })),
}));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: vi.fn(() => ({
    canManageEquipment: vi.fn(() => true),
    canManageWorkOrders: vi.fn(() => true),
    hasRole: vi.fn(() => true)
  }))
}));

vi.mock('@/features/inventory/hooks/useInventoryAccess', () => ({
  useInventoryAccess: vi.fn(() => ({
    currentOrganization: { id: 'org-acme' },
    canView: true,
    canEdit: true,
    isPartsManager: false,
    isPartsConsumer: false,
    isLoading: false,
  })),
}));

vi.mock('@/features/teams/hooks/useTeams', () => ({
  useTeams: vi.fn(() => ({
    teams: [],
    isLoading: false,
    error: null
  }))
}));

// Mock Recharts: chart shells render as <svg> and forward children so StatsCard sparkline
// composition (defs / linearGradient / stop) stays valid in jsdom while preserving fidelity.
vi.mock('recharts', () => ({
  PieChart: ({ children }: { children?: React.ReactNode }) => (
    <svg data-testid="pie-chart">{children}</svg>
  ),
  Pie: ({ children }: { children?: React.ReactNode }) => <g data-testid="pie">{children}</g>,
  Cell: () => <g data-testid="cell" />,
  AreaChart: ({ children }: { children?: React.ReactNode }) => (
    <svg data-testid="area-chart">{children}</svg>
  ),
  Area: () => <path data-testid="area" />,
  BarChart: ({ children }: { children?: React.ReactNode }) => (
    <svg data-testid="bar-chart">{children}</svg>
  ),
  Bar: () => <rect data-testid="bar" />,
  XAxis: () => <g data-testid="x-axis" />,
  YAxis: () => <g data-testid="y-axis" />,
  ZAxis: () => <g data-testid="z-axis" />,
  CartesianGrid: () => <g data-testid="cartesian-grid" />,
  Tooltip: () => <g data-testid="tooltip" />,
  Legend: () => <g data-testid="legend" />,
  ResponsiveContainer: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="responsive-container">{children}</div>
  ),
  ScatterChart: ({ children }: { children?: React.ReactNode }) => (
    <svg data-testid="scatter-chart">{children}</svg>
  ),
  Scatter: () => <g data-testid="scatter" />,
}));

// ============================================
// Helpers
// ============================================

const defaultLayoutMock = {
  activeWidgets: [
    'stats-grid',
    'equipment-by-status',
    'pm-compliance',
    'recent-equipment',
    'recent-work-orders',
    'high-priority-wo',
  ],
  isLoading: false,
  syncPending: false,
  syncError: false,
  retrySync: vi.fn(),
  updateWidgetOrder: vi.fn(),
  addWidget: vi.fn(),
  removeWidget: vi.fn(),
  resetToDefault: vi.fn(),
};

/** Configure mocks to simulate a persona's organization + team access */
function setupPersonaMocks(options: {
  orgName?: string;
  hasTeamAccess: boolean;
  isManager?: boolean;
  userTeamIds?: string[];
  stats?: Record<string, number> | null;
  equipment?: Array<{ id: string; name: string; status: string; manufacturer: string; model: string }>;
  workOrders?: Array<{ due_date?: string; due_date_has_time?: boolean; created_by?: string; id: string; title: string; priority: string; assigneeName: string | null; status: string }>;
  isLoading?: boolean;
}) {
  const {
    orgName = organizations.acme.name,
    hasTeamAccess,
    isManager = false,
    userTeamIds = hasTeamAccess ? ['team-maintenance'] : [],
    stats = { totalEquipment: 10, activeEquipment: 8, maintenanceEquipment: 2, inactiveEquipment: 0, totalWorkOrders: 15, openWorkOrders: 5, overdueWorkOrders: 1, completedWorkOrders: 10, totalTeams: 2 },
    equipment = [],
    workOrders = [],
    isLoading = false
  } = options;

  vi.mocked(useSimpleOrganizationModule.useSimpleOrganization).mockReturnValue({
    currentOrganization: {
      id: organizations.acme.id,
      name: orgName,
      memberCount: organizations.acme.memberCount,
      plan: 'premium',
      maxMembers: organizations.acme.maxMembers,
      features: [...organizations.acme.features],
      userRole: 'admin',
      userStatus: 'active',
      scanLocationCollectionEnabled: false,
    },
    organizationId: organizations.acme.id,
    organizations: [],
    userOrganizations: [],
    setCurrentOrganization: vi.fn(),
    switchOrganization: vi.fn(),
    isLoading: false,
    error: null,
    refetch: vi.fn()
  });

  vi.mocked(useTeamBasedDashboardModule.useTeamBasedDashboardAccess).mockReturnValue({
    userTeamIds,
    hasTeamAccess,
    isManager,
    isLoading: false
  });

  vi.mocked(useTeamBasedDashboardModule.useTeamBasedDashboardStats).mockReturnValue({
    data: stats,
    isLoading,
    error: null,
    isError: false,
    isPending: isLoading,
    isSuccess: !isLoading,
    refetch: vi.fn(),
    fetchStatus: isLoading ? 'fetching' : 'idle'
  } as MockQueryResult);

  vi.mocked(useTeamBasedDashboardModule.useTeamBasedEquipment).mockReturnValue({
    data: equipment,
    isLoading: false,
    error: null,
    isError: false,
    isPending: false,
    isSuccess: true,
    refetch: vi.fn(),
    fetchStatus: 'idle'
  } as MockQueryResult);

  vi.mocked(useTeamBasedDashboardModule.useTeamBasedRecentWorkOrders).mockReturnValue({
    data: workOrders,
    isLoading: false,
    error: null,
    isError: false,
    isPending: false,
    isSuccess: true,
    refetch: vi.fn(),
    fetchStatus: 'idle'
  } as MockQueryResult);

  vi.mocked(useTeamBasedDashboardModule.useTeamFleetEfficiency).mockReturnValue({
    data: [],
    isLoading: false,
    error: null,
    isError: false,
    isPending: false,
    isSuccess: true,
    refetch: vi.fn(),
    fetchStatus: 'idle'
  } as MockQueryResult);

  vi.mocked(useDashboardLayoutModule.useDashboardLayout).mockReturnValue(defaultLayoutMock);
}

// ============================================
// Persona-Driven Tests
// ============================================

describe('Dashboard', () => {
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
    vi.mocked(getSubmittedRequestCounts).mockResolvedValue({ total: 0, pm: 0 });
  });

  it('keeps all dispatch queues available even with widgets hidden', async () => {
    setupPersonaMocks({ hasTeamAccess: true, isManager: true });
    vi.mocked(useDashboardLayoutModule.useDashboardLayout).mockReturnValue({ ...defaultLayoutMock, activeWidgets: [] });
    vi.mocked(getSubmittedRequestCounts).mockResolvedValue({ total: 1, pm: 1 });
    vi.mocked(useWorkPlanningQueue).mockReturnValue({
      data: { total: 2, starts: 1, rows: [] }, managedTeamsOnly: false, isError: false, isPending: false, refetch: vi.fn(),
    });
    vi.mocked(useWorkFollowUpQueue).mockReturnValue({
      data: { total: 1, due: 0, rows: [] }, managedTeamsOnly: false, isError: false, isPending: false,
      refetch: vi.fn(), saveCheck: vi.fn(),
    });
    render(<Dashboard />);
    expect(await screen.findByRole('region', { name: 'Submitted requests' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Work needing planning' })).toHaveTextContent('1 start to confirm · 2 jobs need planning');
    expect(useOfficeQueue).toHaveBeenCalledWith(1, true);
    expect(usePaymentQueue).toHaveBeenCalledWith(1, true);
    expect(useWorkPlanningQueue).toHaveBeenCalledWith(1, true);
    expect(screen.getByRole('region', { name: 'Work order follow-ups' })).toHaveTextContent('1 job · Check scheduled');
    expect(useWorkFollowUpQueue).toHaveBeenCalledWith(1, true);
  });

  describe('submitted requests', () => {
    const inbox = { name: 'Submitted requests' };
    const review = { name: 'Review oldest first' };

    beforeEach(() => {
      const session = useSession();
      const team = useSelectedTeam();
      return () => {
        vi.mocked(useSession).mockReturnValue(session);
        vi.mocked(useSelectedTeam).mockReturnValue(team);
        vi.mocked(useMobileModule.useIsMobile).mockReturnValue(false);
      };
    });

    function setDispatcher(persona: UserPersona, selectedTeamId: string | null) {
      vi.mocked(useSession).mockReturnValue(createMockSessionForPersona(persona));
      vi.mocked(useSimpleOrganizationModule.useSimpleOrganization).mockReturnValue(createMockSimpleOrgForPersona(persona));
      const setSelectedTeamId = vi.fn();
      vi.mocked(useSelectedTeam).mockReturnValue({ selectedTeamId, selectedTeam: null, setSelectedTeamId });
      return setSelectedTeamId;
    }

    it.each([
      { role: 'owner', mobile: false, limit: 5, selection: 'team-field' },
      { role: 'admin', mobile: true, limit: 3, selection: 'unassigned' },
    ] as const)('keeps a full inbox above the top $limit for an $role with a team filter', async ({ role, mobile, limit, selection }) => {
      vi.mocked(useMobileModule.useIsMobile).mockReturnValue(mobile);
      setupPersonaMocks({
        hasTeamAccess: true, isManager: true, userTeamIds: [],
        workOrders: Array.from({ length: 6 }, (_, i) => ({
          id: String(i), title: 'Urgent ' + i, priority: 'high', assigneeName: null, status: 'in_progress',
        })),
      });
      const changeTeam = setDispatcher({ ...personas[role], teamMemberships: [] }, selection);
      vi.mocked(getSubmittedRequestCounts).mockResolvedValue({ total: 8, pm: 2 });
      render(<Dashboard />);

      const notice = await screen.findByRole('region', inbox);
      expect(getSubmittedRequestCounts).toHaveBeenCalledWith(expect.objectContaining({
        status: 'submitted', submittedReview: true, team: { kind: 'all' }, access: { kind: 'org_admin' },
      }));
      expect(notice).toHaveTextContent('8 submitted requests · 2 PM');
      expect(notice).toHaveTextContent('All teams, including equipment without a team');
      expect(notice).toHaveTextContent('Review switches the team filter to All teams');
      expect(within(notice).getByRole('link', review)).toHaveAttribute('href',
        '/dashboard/work-orders?team=all&view=list&status=submitted&review=submitted&sort=created:asc');
      const queue = screen.getByRole('region', { name: 'Priority open work' });
      expect(within(queue).getAllByRole('listitem')).toHaveLength(limit);
      expect(queue).not.toHaveTextContent('submitted');
      expect(changeTeam).not.toHaveBeenCalled();
    });

    it('finds managed teams even with a technician-only team selected and a muted bell', async () => {
      setupPersonaMocks({ hasTeamAccess: true, userTeamIds: ['team-maintenance', 'team-field', 'shop'] });
      const changeTeam = setDispatcher({
        ...personas.teamManager,
        teamMemberships: [
          { teamId: 'team-maintenance', role: 'manager' },
          { teamId: 'team-field', role: 'technician' },
          { teamId: 'shop', role: 'manager' },
        ],
      }, 'team-field');
      vi.mocked(getSubmittedRequestCounts).mockResolvedValue({ total: 1, pm: 1 });
      render(<Dashboard />);
      const notice = await screen.findByRole('region', inbox);
      expect(notice).toHaveTextContent('1 submitted request · 1 PM');
      expect(notice).toHaveTextContent('Teams you manage');
      expect(getSubmittedRequestCounts).toHaveBeenCalledWith(expect.objectContaining({
        team: { kind: 'all' }, access: { kind: 'teams', teamIds: ['shop', 'team-maintenance'] },
      }));
      expect(changeTeam).not.toHaveBeenCalled();
    });

    it.each(['technician', 'requestor', 'viewer'] as const)('never asks for a count for a %s', role => {
      setupPersonaMocks({ hasTeamAccess: true });
      setDispatcher({ ...personas.technician, teamMemberships: [{ teamId: 'team-maintenance', role }] }, null);
      render(<Dashboard />);
      expect(getSubmittedRequestCounts).not.toHaveBeenCalled();
      expect(screen.queryByRole('region', inbox)).not.toBeInTheDocument();
    });

    it('waits for team access and drops a cached inbox when management access ends', async () => {
      setupPersonaMocks({ hasTeamAccess: true });
      setDispatcher(personas.teamManager, null);
      vi.mocked(getSubmittedRequestCounts).mockResolvedValue({ total: 1, pm: 0 });
      const access = vi.mocked(useTeamBasedDashboardModule.useTeamBasedDashboardAccess);
      const ready = access();
      access.mockReturnValue({ ...ready, isLoading: true });
      const { rerender } = render(<Dashboard />);
      expect(getSubmittedRequestCounts).not.toHaveBeenCalled();
      access.mockReturnValue(ready);
      rerender(<Dashboard />);
      expect(await screen.findByRole('region', inbox)).toHaveTextContent('1 submitted request · 0 PM');
      setDispatcher(personas.technician, null);
      rerender(<Dashboard />);
      expect(screen.queryByRole('region', inbox)).not.toBeInTheDocument();
      expect(getSubmittedRequestCounts).toHaveBeenCalledOnce();
    });

    it('hides the cached count offline and skips manual inbox refresh until reconnected', async () => {
      setupPersonaMocks({ hasTeamAccess: true, isManager: true });
      vi.mocked(getSubmittedRequestCounts).mockResolvedValue({ total: 2, pm: 1 });
      render(<Dashboard />);
      expect(await screen.findByRole('region', inbox)).toBeVisible();
      try {
        fireEvent(window, new Event('offline'));
        expect(screen.queryByRole('region', inbox)).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Refresh dashboard' }));
        expect(getSubmittedRequestCounts).toHaveBeenCalledOnce();
      } finally {
        fireEvent(window, new Event('online'));
      }
      expect(await screen.findByRole('region', inbox)).toBeVisible();
    });

    it.each([
      { before: 0, after: 'partial', message: '1 submitted request · PM count unavailable' },
      { before: 1, after: 'error', message: 'Could not count submitted requests.' },
      { before: 1, after: 'empty', message: '' },
    ])('refreshes independently of widgets when counts become $after', async ({ before, after, message }) => {
      setupPersonaMocks({ hasTeamAccess: true, isManager: true });
      vi.mocked(useDashboardLayoutModule.useDashboardLayout).mockReturnValue({ ...defaultLayoutMock, activeWidgets: [] });
      vi.mocked(getSubmittedRequestCounts).mockResolvedValue({ total: before, pm: before });
      render(<Dashboard />);
      if (before) {
        expect(await screen.findByRole('region', inbox)).toHaveTextContent('1 submitted request · 1 PM');
      } else {
        await waitFor(() => expect(getSubmittedRequestCounts).toHaveBeenCalledOnce());
        expect(screen.queryByRole('region', inbox)).not.toBeInTheDocument();
      }

      if (after === 'error') vi.mocked(getSubmittedRequestCounts).mockRejectedValue(new Error('Unavailable'));
      else if (after === 'partial') vi.mocked(getSubmittedRequestCounts).mockResolvedValue({ total: 1, pm: undefined });
      else vi.mocked(getSubmittedRequestCounts).mockResolvedValue({ total: 0, pm: 0 });
      await userEvent.click(screen.getByRole('button', { name: 'Refresh dashboard' }));
      await waitFor(() => expect(getSubmittedRequestCounts).toHaveBeenCalledTimes(2));
      if (message) {
        await waitFor(() => expect(screen.getByRole('region', inbox)).toHaveTextContent(message));
        const notice = screen.getByRole('region', inbox);
        expect(notice).not.toHaveTextContent('switches');
        expect(within(notice).getByRole('link', review)).toBeVisible();
      } else {
        await waitFor(() => expect(screen.queryByRole('region', inbox)).not.toBeInTheDocument());
      }
    });
  });

  it('forces a fresh session on explicit team membership retry', async () => {
    setupPersonaMocks({ hasTeamAccess: true });
    const session = useSession();
    const memberships = useTeamMembership();
    vi.mocked(useSession).mockReturnValue(session);
    vi.mocked(useTeamMembership).mockReturnValue({ ...memberships, error: 'offline' });
    try {
      render(<Dashboard />);
      const alert = screen.getByText(/couldn’t load team memberships/i).closest<HTMLElement>('[role="alert"]');
      await userEvent.click(within(alert!).getByRole('button', { name: 'Try again' }));
      expect(session.refreshSession).toHaveBeenCalledWith(true);
    } finally {
      vi.mocked(useTeamMembership).mockReturnValue(memberships);
    }
  });

  it('refreshes active widgets together while visible and stops after unmount', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const requests = vi.spyOn(QueryClient.prototype, 'refetchQueries').mockResolvedValue(undefined);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    try {
      setupPersonaMocks({ hasTeamAccess: true });
      const { unmount } = render(<Dashboard />);
      requests.mockClear();
      vi.advanceTimersByTime(60_000);
      expect(requests).toHaveBeenCalledWith(
        { type: 'active', predicate: expect.any(Function) }, { cancelRefetch: false },
      );
      hidden.mockReturnValue(true);
      vi.advanceTimersByTime(60_000);
      expect(requests).toHaveBeenCalledOnce();
      hidden.mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(requests).toHaveBeenCalledTimes(2);
      unmount();
      vi.advanceTimersByTime(60_000);
      expect(requests).toHaveBeenCalledTimes(2);
    } finally {
      requests.mockRestore();
      hidden.mockRestore();
      vi.useRealTimers();
    }
  });

  it('reprioritizes an unchanged order when a refresh crosses its deadline', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-04-15T10:00:00Z'));
      setupPersonaMocks({
        hasTeamAccess: true,
        workOrders: [
          ...Array.from({ length: 5 }, (_, index) => ({
            id: String(index), title: 'Job ' + index, priority: 'high', assigneeName: null, status: 'submitted',
          })),
          { id: 'due', title: 'Timed job', priority: 'low', assigneeName: null, status: 'submitted',
            due_date: '2026-04-15T10:01:00Z', due_date_has_time: true },
        ],
      });
      const { rerender } = render(<Dashboard />);
      const queue = screen.getByRole('region', { name: 'Priority open work' });
      expect(queue).not.toHaveTextContent('Timed job');
      vi.setSystemTime(new Date('2026-04-15T10:02:00Z'));
      rerender(<Dashboard />);
      expect(queue.querySelector('li')).toHaveTextContent('Timed job');
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses the requestor role on the selected team even if another team is managed', () => {
    setupPersonaMocks({
      hasTeamAccess: true,
      userTeamIds: ['a', 'b'],
      workOrders: [
        { id: 'mine', title: 'Requested repair', priority: 'low', assigneeName: null, status: 'submitted', created_by: 'user-1' },
        { id: 'other', title: 'Other repair', priority: 'high', assigneeName: null, status: 'submitted', created_by: 'other' },
      ],
    });
    const team = useSelectedTeam();
    const memberships = useTeamMembership();
    vi.mocked(useSelectedTeam).mockReturnValue({ ...team, selectedTeamId: 'b' });
    vi.mocked(useTeamMembership).mockReturnValue({ ...memberships, teamMemberships: [
      { team_id: 'a', team_name: 'A', joined_date: '2026-01-01', role: 'manager' },
      { team_id: 'b', team_name: 'B', joined_date: '2026-01-01', role: 'requestor' },
    ] });
    try {
      render(<Dashboard />);
      const queue = screen.getByRole('region', { name: 'Priority open work' });
      expect(queue).toHaveTextContent('My open requests');
      expect(queue).toHaveTextContent('Requested repair');
      expect(queue).not.toHaveTextContent('Other repair');
    } finally {
      vi.mocked(useSelectedTeam).mockReturnValue(team);
      vi.mocked(useTeamMembership).mockReturnValue(memberships);
    }
  });

  // --------------------------------------------------------
  // Alice Owner — opens the dashboard for a daily overview
  // --------------------------------------------------------
  describe('as Alice Owner reviewing the daily fleet overview', () => {
    beforeEach(() => {
      setupPersonaMocks({
        hasTeamAccess: true,
        isManager: true,
        userTeamIds: [personas.owner.teamMemberships[0].teamId],
        equipment: [
          { id: eqFixtures.forklift1.id, name: eqFixtures.forklift1.name, status: 'active', manufacturer: 'Toyota', model: '8FGU25' },
          { id: eqFixtures.crane.id, name: eqFixtures.crane.name, status: 'active', manufacturer: 'Konecranes', model: 'CXT-10' },
          { id: eqFixtures.forklift2.id, name: eqFixtures.forklift2.name, status: 'maintenance', manufacturer: 'Toyota', model: '8FGU25' },
        ],
        workOrders: [
          { id: woFixtures.assigned.id, title: woFixtures.assigned.title, priority: 'high', assigneeName: personas.technician.name, status: 'assigned' },
          { id: woFixtures.inProgress.id, title: woFixtures.inProgress.title, priority: 'high', assigneeName: personas.multiTeamTechnician.name, status: 'in_progress' },
        ]
      });
    });

    it('shows the dashboard heading', () => {
      setupPersonaMocks({
        hasTeamAccess: true,
        isManager: true,
        userTeamIds: [personas.owner.teamMemberships[0].teamId],
        stats: {
          totalEquipment: 10,
          activeEquipment: 10,
          maintenanceEquipment: 0,
          inactiveEquipment: 0,
          totalWorkOrders: 15,
          openWorkOrders: 5,
          overdueWorkOrders: 0,
          completedWorkOrders: 10,
          totalTeams: 2,
        },
        equipment: [
          { id: eqFixtures.forklift1.id, name: eqFixtures.forklift1.name, status: 'active', manufacturer: 'Toyota', model: '8FGU25' },
          { id: eqFixtures.crane.id, name: eqFixtures.crane.name, status: 'active', manufacturer: 'Konecranes', model: 'CXT-10' },
        ],
        workOrders: [
          { id: woFixtures.assigned.id, title: woFixtures.assigned.title, priority: 'high', assigneeName: personas.technician.name, status: 'assigned' },
        ],
      });
      render(<Dashboard />);
      expect(screen.getByRole('heading', { name: /dashboard/i })).toBeInTheDocument();
    });

    it('displays the dashboard options button', () => {
      render(<Dashboard />);
      expect(screen.getByTitle('Dashboard settings')).toBeInTheDocument();
    });

    it(
      'displays widget content after lazy loading',
      async () => {
        render(<Dashboard />);
        await waitFor(
          () => {
            expect(screen.getByText('Total Equipment')).toBeInTheDocument();
          },
          { timeout: 15_000 }
        );
      },
      20_000
    );

    it('shows recent equipment for fleet monitoring', async () => {
      render(<Dashboard />);
      await waitFor(
        () => {
          expect(screen.getByText('Recent Equipment')).toBeInTheDocument();
          expect(screen.getByText(eqFixtures.forklift1.name)).toBeInTheDocument();
        },
        { timeout: 5000 }
      );
    });

    it('shows recent work orders for workload tracking', async () => {
      render(<Dashboard />);
      await waitFor(() => {
        expect(screen.getByText('Recent Work Orders')).toBeInTheDocument();
      });
    });

    it('shows high-priority work orders widget', async () => {
      render(<Dashboard />);
      await waitFor(() => {
        expect(screen.getByText('High Priority Work Orders')).toBeInTheDocument();
      });
    });
  });

  // --------------------------------------------------------
  // Carol Manager — checks team performance metrics
  // --------------------------------------------------------
  describe('as Carol Manager checking team performance', () => {
    beforeEach(() => {
      setupPersonaMocks({
        hasTeamAccess: true,
        isManager: false,
        userTeamIds: [personas.teamManager.teamMemberships[0].teamId],
        equipment: [
          { id: eqFixtures.forklift1.id, name: eqFixtures.forklift1.name, status: 'active', manufacturer: 'Toyota', model: '8FGU25' },
        ],
        workOrders: [
          { id: woFixtures.submitted.id, title: woFixtures.submitted.title, priority: 'medium', assigneeName: null, status: 'submitted' },
        ]
      });
    });

    it('shows work orders the team is responsible for', async () => {
      render(<Dashboard />);
      await waitFor(() => {
        const queue = screen.getByRole('region', { name: 'Priority open work' });
        expect(queue).toHaveTextContent(woFixtures.submitted.title);
        expect(queue.querySelector('li a')).toHaveAttribute('href', '/dashboard/work-orders/' + woFixtures.submitted.id);
      });
    });
  });

  // --------------------------------------------------------
  // Frank (readOnlyMember) — no teams, sees guidance card
  // --------------------------------------------------------
  describe('as Frank (read-only member with no teams)', () => {
    beforeEach(() => {
      setupPersonaMocks({
        hasTeamAccess: false,
        isManager: false,
        userTeamIds: [],
        stats: null,
        equipment: [],
        workOrders: []
      });
    });

    it('shows the "no teams" guidance card', () => {
      render(<Dashboard />);
      expect(screen.getAllByText(`Welcome to ${organizations.acme.name}`).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/not yet a member of any teams/i)).toBeInTheDocument();
    });

    it('tells the user to contact an administrator', () => {
      render(<Dashboard />);
      expect(screen.getByText(/contact an organization administrator/i)).toBeInTheDocument();
    });

    it('does NOT show the dashboard grid', () => {
      render(<Dashboard />);
      expect(screen.queryByTestId('dashboard-grid')).not.toBeInTheDocument();
    });
  });

  // --------------------------------------------------------
  // Edge case: no organization selected (first-time user)
  // --------------------------------------------------------
  describe('when no organization is selected (new user)', () => {
    beforeEach(() => {
      vi.mocked(useSimpleOrganizationModule.useSimpleOrganization).mockReturnValue({
        organizations: [],
        userOrganizations: [],
        currentOrganization: null,
        organizationId: null,
        setCurrentOrganization: vi.fn(),
        switchOrganization: vi.fn(),
        isLoading: false,
        error: null,
        refetch: vi.fn()
      });
      vi.mocked(useTeamBasedDashboardModule.useTeamBasedDashboardAccess).mockReturnValue({
        userTeamIds: [],
        hasTeamAccess: false,
        isManager: false,
        isLoading: false
      });
      vi.mocked(useTeamBasedDashboardModule.useTeamBasedDashboardStats).mockReturnValue({
        data: null, isLoading: false, error: null, isError: false, isPending: false, isSuccess: true, refetch: vi.fn(), fetchStatus: 'idle'
      } as MockQueryResult);
      vi.mocked(useTeamBasedDashboardModule.useTeamBasedEquipment).mockReturnValue({
        data: [], isLoading: false, error: null, isError: false, isPending: false, isSuccess: true, refetch: vi.fn(), fetchStatus: 'idle'
      } as MockQueryResult);
      vi.mocked(useTeamBasedDashboardModule.useTeamBasedRecentWorkOrders).mockReturnValue({
        data: [], isLoading: false, error: null, isError: false, isPending: false, isSuccess: true, refetch: vi.fn(), fetchStatus: 'idle'
      } as MockQueryResult);
      vi.mocked(useTeamBasedDashboardModule.useTeamFleetEfficiency).mockReturnValue({
        data: [], isLoading: false, error: null, isError: false, isPending: false, isSuccess: true, refetch: vi.fn(), fetchStatus: 'idle'
      } as MockQueryResult);
      vi.mocked(useDashboardLayoutModule.useDashboardLayout).mockReturnValue(defaultLayoutMock);
    });

    it('prompts user to select an organization', () => {
      render(<Dashboard />);
      expect(screen.getByText(/select an organization/i)).toBeInTheDocument();
    });
  });

  // --------------------------------------------------------
  // Loading state — skeleton UX while data loads
  // --------------------------------------------------------
  describe('while data is loading', () => {
    beforeEach(() => {
      setupPersonaMocks({
        hasTeamAccess: true,
        isManager: true,
        stats: null,
        isLoading: true
      });
    });

    it('shows the loading header instead of the widget grid while the layout loads', () => {
      vi.mocked(useDashboardLayoutModule.useDashboardLayout).mockReturnValue({
        ...defaultLayoutMock,
        isLoading: true,
      });

      render(<Dashboard />);

      expect(screen.getByRole('heading', { name: /dashboard/i })).toBeInTheDocument();
      expect(screen.getByText('Loading your fleet overview...')).toBeInTheDocument();
      expect(screen.queryByTestId('dashboard-grid')).not.toBeInTheDocument();
      expect(screen.queryByTitle('Dashboard settings')).not.toBeInTheDocument();
    });
  });

  // --------------------------------------------------------
  // Dashboard grid system
  // --------------------------------------------------------
  describe('dashboard grid system', () => {
    beforeEach(() => {
      setupPersonaMocks({
        hasTeamAccess: true,
        isManager: true,
      });
    });

    it('does not offer first order creation while an existing order is missing from the queue', () => {
      setupPersonaMocks({
        hasTeamAccess: true, isManager: true,
        stats: { totalEquipment: 1, totalWorkOrders: 1, openWorkOrders: 1, completedWorkOrders: 0 },
      });
      render(<Dashboard />);
      expect(screen.queryByRole('region', { name: 'Shop setup' })).toBeNull();
    });

    it('reports a failed priority query even when Recent Work Orders is present', async () => {
      const refetch = vi.fn();
      const recent = vi.mocked(useTeamBasedDashboardModule.useTeamBasedRecentWorkOrders);
      const original = recent.getMockImplementation();
      recent.mockImplementation((org, open) => open ? ({
        data: [], isLoading: false, isError: true, isPending: false, isSuccess: false,
        error: new Error('unavailable'), refetch, fetchStatus: 'idle',
      } as MockQueryResult) : original!(org, open));
      render(<Dashboard />);
      const alert = await screen.findByText(/couldn’t load priority work orders/i);
      const panel = alert.closest<HTMLElement>('[role="alert"]');
      expect(panel).not.toBeNull();
      await userEvent.click(within(panel!).getByRole('button', { name: /try again/i }));
      expect(refetch).toHaveBeenCalledOnce();
    });

    it('renders the static dashboard grid', async () => {
      render(<Dashboard />);
      await waitFor(() => {
        expect(screen.getByTestId('dashboard-grid')).toBeInTheDocument();
      });
    });

    it('renders widgets based on activeWidgets from layout hook', async () => {
      render(<Dashboard />);
      await waitFor(() => {
        const grid = screen.getByTestId('dashboard-grid');
        // 6 default widget slots rendered (stats-grid, equipment-by-status, pm-compliance, recent-equipment, recent-work-orders, high-priority-wo)
        expect(grid.children.length).toBe(6);
      });
    });

    it('shows empty state when no widgets are active', () => {
      vi.mocked(useDashboardLayoutModule.useDashboardLayout).mockReturnValue({
        ...defaultLayoutMock,
        activeWidgets: [],
      });
      render(<Dashboard />);
      expect(screen.getByText(/no widgets on your dashboard/i)).toBeInTheDocument();
    });

    it('opens the dashboard options menu with the widget manager entry', async () => {
      const user = userEvent.setup();
      render(<Dashboard />);

      expect(screen.queryByRole('menuitem', { name: /customize widgets/i })).not.toBeInTheDocument();
      await user.click(screen.getByTitle('Dashboard settings'));

      expect(await screen.findByRole('menuitem', { name: /customize widgets/i })).toBeInTheDocument();
    });
  });

  describe('mobile dashboard layout (#836)', () => {
    beforeEach(() => {
      vi.mocked(useMobileModule.useIsMobile).mockReturnValue(true);
      setupPersonaMocks({
        hasTeamAccess: true,
        isManager: true,
        userTeamIds: [personas.owner.teamMemberships[0].teamId],
        stats: {
          totalEquipment: 10,
          activeEquipment: 8,
          maintenanceEquipment: 1,
          inactiveEquipment: 1,
          totalWorkOrders: 15,
          openWorkOrders: 5,
          overdueWorkOrders: 2,
          completedWorkOrders: 10,
          totalTeams: 2,
        },
        equipment: [
          { id: eqFixtures.forklift1.id, name: eqFixtures.forklift1.name, status: 'active', manufacturer: 'Toyota', model: '8FGU25' },
        ],
        workOrders: [
          { id: woFixtures.assigned.id, title: woFixtures.assigned.title, priority: 'high', assigneeName: personas.technician.name, status: 'assigned' },
        ],
      });
    });

    afterEach(() => {
      vi.mocked(useMobileModule.useIsMobile).mockReturnValue(false);
    });

    it('renders Scan QR hero linking to in-app dashboard scanner', () => {
      render(<Dashboard />);
      const hero = screen.getByTestId('mobile-dashboard-scan-hero');
      expect(hero).toHaveAttribute('href', '/dashboard/scan');
    });

    it('shows full-width alert card when urgent counts exist', () => {
      render(<Dashboard />);
      expect(screen.getByTestId('dashboard-mobile-alert-card')).toBeInTheDocument();
    });

    it('still exposes dashboard heading for assistive tech', () => {
      render(<Dashboard />);
      expect(screen.getByRole('heading', { name: /^dashboard$/i })).toBeInTheDocument();
    });
  });
});
