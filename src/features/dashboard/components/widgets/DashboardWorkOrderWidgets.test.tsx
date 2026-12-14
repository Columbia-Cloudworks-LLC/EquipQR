import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import StatsGridWidget from './StatsGridWidget';
import HighPriorityWOWidget from './HighPriorityWOWidget';

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'org-1' } }),
}));
vi.mock('@/features/dashboard/hooks/useDashboardWidgets', () => ({
  useDashboardTrends: () => ({}),
}));
vi.mock('@/features/teams/hooks/useTeamBasedDashboard', () => ({
  useTeamBasedDashboardStats: () => ({ data: { openWorkOrders: 1, totalWorkOrders: 3 } }),
  useTeamBasedRecentWorkOrders: () => ({
    data: ['cancelled', 'completed', 'on_hold'].map(status => ({ status, title: status, priority: 'high' })),
  }),
}));
vi.mock('@/features/dashboard/components/DashboardStatsGrid', () => ({
  DashboardStatsGrid: ({ activeWorkOrdersCount }: { activeWorkOrdersCount: number }) =>
    <span>{activeWorkOrdersCount} active</span>,
}));
vi.mock('@/features/dashboard/components/DashboardHighPriorityWorkOrdersCard', () => ({
  DashboardHighPriorityWorkOrdersCard: ({ workOrders }: { workOrders: { title: string }[] }) =>
    <ul>{workOrders.map(row => <li key={row.title}>{row.title}</li>)}</ul>,
}));

describe('dashboard work order status', () => {
  it('uses the open count from the same statistics as the total', () => {
    render(<StatsGridWidget />);
    expect(screen.getByText('1 active')).toBeInTheDocument();
  });

  it('keeps on-hold work and omits completed and cancelled alerts', () => {
    render(<HighPriorityWOWidget />);
    expect(screen.getByText('on_hold')).toBeInTheDocument();
    expect(screen.queryByText('completed')).not.toBeInTheDocument();
    expect(screen.queryByText('cancelled')).not.toBeInTheDocument();
  });
});
