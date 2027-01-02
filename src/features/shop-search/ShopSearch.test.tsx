import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { ShopSearch } from './ShopSearch';

const api = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: api }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'owner' } }) }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'shop', name: 'Demo' } }),
}));

function CurrentPath() {
  return <span>{useLocation().pathname}</span>;
}

function show() {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <ShopSearch /><CurrentPath />
  </QueryClientProvider></MemoryRouter>);
}

const input = async () => {
  // SearchResults is lazy. Wait for its import before querying the dialog controls.
  await act(async () => { await vi.dynamicImportSettled(); });
  return screen.findByPlaceholderText(/Unit, serial/);
};
const part = { id: 'filter', kind: 'part', label: 'Air filter', detail: '1R-0750' };
beforeEach(() => {
  vi.clearAllMocks();
  api.rpc.mockReturnValue({ abortSignal: async () => ({ data: [part] }) });
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

it('opens by keyboard and rejects all-wildcard searches', async () => {
  show();
  fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
  fireEvent.change(await input(), { target: { value: '*** x' } });
  expect(screen.getByText('Enter at least two characters.')).toBeInTheDocument();
  expect(api.rpc).not.toHaveBeenCalled();
});

it('preserves server matches, keyboard choices and the current organization', async () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Search shop, Ctrl / ⌘ K' }));
  const field = await input();
  fireEvent.change(field, { target: { value: ' 1R*750 ' } });
  const row = await screen.findByRole('option', { name: /Air filter/ });
  expect(api.rpc).toHaveBeenCalledWith('search_shop', { p_org: 'shop', p_query: '1R*750' });
  await waitFor(() => expect(row).toHaveAttribute('aria-selected', 'true'));
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(await screen.findByText('/dashboard/inventory/filter')).toBeInTheDocument();
});

it('opens an unlinked customer and allows returning to search', async () => {
  api.rpc.mockReturnValue({ abortSignal: async () => ({
    data: [{ ...part, kind: 'customer', label: 'Quarry', detail: '555-0101' }],
  }) });
  api.from.mockImplementation(() => {
    const chain = { select: () => chain, eq: () => chain, order: () => chain, range: () => chain,
      abortSignal: async () => ({ data: [], error: null }) };
    return chain;
  });
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Search shop, Ctrl / ⌘ K' }));
  fireEvent.change(await input(), { target: { value: 'qua' } });
  fireEvent.click(await screen.findByRole('option'));
  expect(await screen.findByText('No linked teams or machines.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Back to search' }));
  expect(await input()).toHaveValue('qua');
});

it.each([['WO-ABCD1234', 'ABCD1234'], ['abcd...5678', 'abcd*5678']])(
  'accepts the job identifier %s and keeps literal part matches', async (value, normalized) => {
    api.rpc.mockImplementation((_name, { p_query }) => ({
      abortSignal: async () => ({ data: p_query === normalized
        ? [{ kind: 'work_order', id: 'abcd1234-5678', label: 'Oil change', detail: '' }] : [part] }),
    }));
    show();
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    fireEvent.change(await input(), { target: { value } });
    expect(await screen.findByText('WO-ABCD1234 · Oil change')).toBeInTheDocument();
    expect(screen.getByText('Air filter')).toBeInTheDocument();
  },
);

it('shows further equipment linked to a customer', async () => {
  api.rpc.mockReturnValue({ abortSignal: async () => ({ data: [{ ...part, kind: 'customer' }] }) });
  api.from.mockImplementation((table: string) => {
    const machines = Array.from({ length: 13 }, (_, i) => ({ id: String(i), name: 'Unit ' + (i + 1) }));
    const chain = { select: () => chain, eq: () => chain, order: () => chain,
      range: (start: number, end: number) => ({
        abortSignal: async () => ({ data: table === 'equipment' ? machines.slice(start, end + 1) : [], error: null }),
      }) };
    return chain;
  });
  show();
  fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
  fireEvent.change(await input(), { target: { value: 'air' } });
  fireEvent.click(await screen.findByRole('option'));
  fireEvent.click(await screen.findByText('Show more linked records'));
  expect(await screen.findByText('Unit 13')).toBeInTheDocument();
  expect(screen.queryByText('Show more linked records')).not.toBeInTheDocument();
});

it('distinguishes a failed request from an empty result', async () => {
  api.rpc.mockReturnValueOnce({ abortSignal: async () => ({ error: new Error('unavailable') }) })
    .mockReturnValue({ abortSignal: async () => ({ data: [] }) });
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Search shop, Ctrl / ⌘ K' }));
  fireEvent.change(await input(), { target: { value: 'loader' } });
  fireEvent.click(await screen.findByText('Retry'));
  expect(await screen.findByText(/No matches/)).toBeInTheDocument();
});
