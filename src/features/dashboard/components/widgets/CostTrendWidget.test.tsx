import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import CostTrendWidget from './CostTrendWidget';

const trend = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrganization: { id: 'org' } }) }));
vi.mock('@/features/dashboard/hooks/useDashboardWidgets', () => ({ useCostTrend: trend }));
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: React.PropsWithChildren) => children,
  LineChart: ({ data }: { data: unknown }) => <output>{JSON.stringify(data)}</output>,
  Line: () => null, CartesianGrid: () => null, XAxis: () => null, YAxis: () => null, Tooltip: () => null,
}));

it('groups early and late local Monday costs with Sunday in the same business week', () => {
  trend.mockReturnValue({ data: [
    { createdAt: new Date(2026, 0, 5, 0, 1).toISOString(), totalPriceCents: 100 },
    { createdAt: new Date(2026, 0, 5, 23, 59).toISOString(), totalPriceCents: 200 },
    { createdAt: new Date(2026, 0, 11, 23, 59).toISOString(), totalPriceCents: 300 },
  ] });
  render(<CostTrendWidget />);
  fireEvent.click(screen.getByText('Week'));
  expect(JSON.parse(screen.getByRole('status').textContent ?? '[]')).toEqual([{ period: '2026-01-05', totalCents: 600 }]);
});

it('offers retry instead of asking the user to record more costs on failure', () => {
  const refetch = vi.fn();
  trend.mockReturnValue({ isError: true, refetch });
  render(<CostTrendWidget />);
  expect(screen.queryByText('No cost data')).toBeNull();
  fireEvent.click(screen.getByText('Try again'));
  expect(refetch).toHaveBeenCalledOnce();
});
