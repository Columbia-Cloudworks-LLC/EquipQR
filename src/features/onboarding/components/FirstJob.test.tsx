import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { FirstJob } from './FirstJob';

const from = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));

function show(count: number, scanned: boolean, order?: string, status = 'active') {
  from.mockImplementation((table: string) => {
    let row = table === 'equipment' ? { id: 'loader' } : scanned ? { id: 'scan' } : null;
    const chain = {
      is: () => chain, select: () => chain, order: () => chain, limit: () => chain, abortSignal: () => chain,
      eq: (column: string, value: string) => {
        if (table === 'equipment' && column === 'status' && value !== status) row = null;
        return chain;
      },
      maybeSingle: async () => ({ data: row, error: null }),
    };
    return chain;
  });
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <FirstJob org="shop" equipmentCount={count} order={order} />
  </QueryClientProvider></MemoryRouter>);
}

it('starts an empty shop at equipment creation', () => {
  show(0, false);
  expect(screen.getByRole('link')).toHaveAttribute('href', '/dashboard/equipment?create=true');
  expect(screen.getByText('0 of 3')).toBeInTheDocument();
});

it.each(['active', 'maintenance', 'inactive'])('offers the label and first job for a machine with status %s', async status => {
  show(1, false, undefined, status);
  expect(await screen.findByText('1 of 3')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Print and scan/ })).toHaveAttribute('href', '/dashboard/equipment/loader?showQR=true');
  expect(screen.getByRole('link', { name: /Close your first/ })).toHaveAttribute('href', '/dashboard/equipment/loader?createWorkOrder=true');
});

it('counts a recorded scan and resumes an existing order', async () => {
  show(1, true, 'ticket');
  expect(await screen.findByText('2 of 3')).toBeInTheDocument();
  expect(screen.getByRole('link')).toHaveAttribute('href', '/dashboard/work-orders/ticket');
});
