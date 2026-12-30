import React from 'react';
import { fireEvent, render, screen } from '@vitest-harness/utils/test-utils';
import { expect, it, vi } from 'vitest';
import { ScatterPointShape } from './ClusterBadge';
import { jitterPoints } from '../utils/jitterPoints';
import FleetEfficiencyScatterPlotCard from './FleetEfficiencyScatterPlotCard';

const fleet = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'org' } }),
}));
vi.mock('@/features/teams/hooks/useTeamBasedDashboard', () => ({
  useTeamFleetEfficiency: fleet,
  useTeamBasedEquipment: () => ({ data: [{ team_id: 'east' }, { team_id: null }] }),
}));
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: React.PropsWithChildren) => children,
  ScatterChart: ({ children }: React.PropsWithChildren) => children,
  Scatter: ({ data }: { data: unknown }) => <output>{JSON.stringify(data)}</output>,
  CartesianGrid: () => null, XAxis: () => null, YAxis: () => null, ZAxis: () => null, Tooltip: () => null,
}));

it('uses the live equipment list for team counts and omits teams with only released machines', () => {
  fleet.mockReturnValue({ data: [
    { teamId: 'east', teamName: 'East', equipmentCount: 3, activeWorkOrdersCount: 1 },
    { teamId: 'west', teamName: 'West', equipmentCount: 1, activeWorkOrdersCount: 0 },
  ] });
  render(<FleetEfficiencyScatterPlotCard />);
  expect(JSON.parse(screen.getByRole('status').textContent ?? '[]')).toEqual([
    expect.objectContaining({ teamId: 'east', equipmentCount: 1, activeWorkOrdersCount: 1 }),
  ]);
});

it('selects individual fleet points with the keyboard or pointer', () => {
  const [point] = jitterPoints([{ teamId: 'east', teamName: 'East', equipmentCount: 1, activeWorkOrdersCount: 0 }]);
  const select = vi.fn();
  render(<svg><ScatterPointShape payload={point} onTeamSelect={select} /></svg>);
  const dot = screen.getByRole('button', { name: /East/ });
  expect(dot).toHaveAttribute('tabindex', '0');
  fireEvent.keyDown(dot, { key: 'Enter' });
  fireEvent.keyDown(dot, { key: ' ' });
  fireEvent.click(dot);
  expect(select.mock.calls.map(([selected]) => selected)).toEqual([point, point, point]);
});

it('offers retry after a failed fleet request', () => {
  const refetch = vi.fn();
  fleet.mockReturnValue({ isError: true, refetch });
  render(<FleetEfficiencyScatterPlotCard />);
  expect(screen.queryByText('No fleet efficiency data')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(refetch).toHaveBeenCalledOnce();
});
