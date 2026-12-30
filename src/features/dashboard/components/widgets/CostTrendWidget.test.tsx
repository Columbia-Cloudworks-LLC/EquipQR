import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CostTrendWidget from './CostTrendWidget';

const trend = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrganization: { id: 'org' } }) }));
vi.mock('@/features/dashboard/hooks/useDashboardWidgets', () => ({ useCostTrend: trend }));
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: React.PropsWithChildren) => children,
  LineChart: ({ data }: { data: unknown }) => <output>{JSON.stringify(data)}</output>,
  Line: () => null, CartesianGrid: () => null, XAxis: () => null, YAxis: () => null, Tooltip: () => null,
}));

afterEach(() => { vi.useRealTimers(); });

it('fills every missing month and excludes the thirteenth month', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 31));
  trend.mockReturnValue({ data: [
    { createdAt: new Date(2025, 11, 31).toISOString(), totalPriceCents: 300 },
    { createdAt: new Date(2026, 0, 1).toISOString(), totalPriceCents: 125 },
    { createdAt: new Date(2026, 11, 1).toISOString(), totalPriceCents: 250 },
  ] });
  render(<CostTrendWidget />);
  const points = JSON.parse(screen.getByRole('status').textContent ?? '[]');
  expect(points).toHaveLength(12);
  expect(points[0]).toEqual({ period: '2026-01', totalCents: 125 });
  expect(points[1]).toEqual({ period: '2026-02', totalCents: 0 });
  expect(points[11]).toEqual({ period: '2026-12', totalCents: 250 });
});

it('groups early and late local Monday costs with Sunday in the same business week', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 0, 12));
  trend.mockReturnValue({ data: [
    { createdAt: new Date(2026, 0, 5, 0, 1).toISOString(), totalPriceCents: 100 },
    { createdAt: new Date(2026, 0, 5, 23, 59).toISOString(), totalPriceCents: 200 },
    { createdAt: new Date(2026, 0, 11, 23, 59).toISOString(), totalPriceCents: 300 },
  ] });
  render(<CostTrendWidget />);
  fireEvent.click(screen.getByText('Week'));
  const points = JSON.parse(screen.getByRole('status').textContent ?? '[]');
  expect(points).toHaveLength(12);
  expect(points.slice(-2)).toEqual([
    { period: '2026-01-05', totalCents: 600 }, { period: '2026-01-12', totalCents: 0 },
  ]);
});

it('rolls unchanged costs into a new period after refresh', () => {
  const data = [{ createdAt: new Date(2026, 0, 3).toISOString(), totalPriceCents: 200 }];
  trend.mockReturnValue({ data, dataUpdatedAt: new Date(2026, 0, 31).getTime() });
  const { rerender } = render(<CostTrendWidget />);
  expect(screen.getByRole('status')).toHaveTextContent('2026-01');
  trend.mockReturnValue({ data, dataUpdatedAt: new Date(2026, 1, 1).getTime() });
  rerender(<CostTrendWidget />);
  expect(screen.getByRole('status')).toHaveTextContent('2026-02');
});

it('offers retry instead of asking the user to record more costs on failure', () => {
  const refetch = vi.fn();
  trend.mockReturnValue({ isError: true, refetch });
  render(<CostTrendWidget />);
  expect(screen.queryByText('No cost data')).toBeNull();
  fireEvent.click(screen.getByText('Try again'));
  expect(refetch).toHaveBeenCalledOnce();
});
