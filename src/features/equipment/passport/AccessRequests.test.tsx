import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { AccessRequests } from './AccessRequests';

const mock = vi.hoisted(() => ({ rpc: vi.fn(), success: vi.fn(), error: vi.fn(), online: true }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: mock.rpc } }));
vi.mock('sonner', () => ({ toast: { success: mock.success, error: mock.error } }));
vi.mock('@/hooks/useBrowserOnline', () => ({ useBrowserOnline: () => mock.online }));

const item = {
  id: 'request', equipmentId: 'unit', machine: 'Loader 12', email: 'customer@shop.test',
  role: 'viewer', teamId: 'crew', team: 'East', blocked: null, requestedAt: '2026-01-02T15:45:00Z',
};
function queue(data: object[]) {
  mock.rpc.mockReturnValueOnce({ abortSignal: async () => ({ data, error: null }) });
}
function show(equipment?: string) {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <AccessRequests org="shop" equipment={equipment} />
  </QueryClientProvider></MemoryRouter>);
}
const button = (name: string) => screen.findByRole('button', { name });
beforeEach(() => { mock.rpc.mockReset(); mock.success.mockClear(); mock.error.mockClear(); mock.online = true; });

it('links the Members inbox to the machine and confirms team-wide access before granting', async () => {
  queue([item]);
  mock.rpc.mockResolvedValueOnce({ data: [], error: null });
  queue([]);
  show();
  expect(await screen.findByRole('link', { name: 'Loader 12' })).toHaveAttribute('href', '/dashboard/equipment/unit');
  fireEvent.click(await button('Review access'));
  expect(screen.getByText('every machine on this team')).toBeVisible();
  expect(screen.getByRole('dialog')).toHaveTextContent('They cannot request service');
  fireEvent.click(await button('Cancel'));
  expect(mock.rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(await button('Review access'));
  fireEvent.click(await button('Approve access'));
  await waitFor(() => expect(mock.success).toHaveBeenCalledWith('Viewer access approved'));
  expect(mock.rpc).toHaveBeenNthCalledWith(2, 'review_equipment_access', {
    p_org: 'shop', p_request: 'request', p_team: 'crew', p_equipment: 'unit', p_action: 'approve',
  });
  await waitFor(() => expect(screen.queryByText(item.email)).not.toBeInTheDocument());
});

it('blocks approval without an assigned team and allows a decline', async () => {
  queue([{ ...item, teamId: null, team: null, blocked: 'Assign a team first.' }]);
  mock.rpc.mockResolvedValueOnce({ data: [], error: null });
  queue([]);
  show('unit');
  expect(await button('Review access')).toBeDisabled();
  expect(screen.getByText('Assign a team first.')).toBeVisible();
  fireEvent.click(await button('Decline'));
  fireEvent.click(await button('Decline request'));
  expect(mock.rpc).toHaveBeenNthCalledWith(2, 'review_equipment_access', expect.objectContaining({
    p_action: 'decline', p_equipment: 'unit', p_request: 'request',
  }));
  await waitFor(() => expect(screen.queryByText(item.email)).not.toBeInTheDocument());
});

it('reloads after a stale decision and never announces success', async () => {
  queue([{ ...item, role: 'requestor' }]);
  mock.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Already reviewed' } });
  queue([]);
  show('unit');
  fireEvent.click(await button('Review access'));
  expect(screen.getByRole('dialog')).toHaveTextContent('and request service');
  fireEvent.click(await button('Approve access'));
  await waitFor(() => expect(mock.error).toHaveBeenCalled());
  expect(mock.success).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByText(item.email)).not.toBeInTheDocument());
});

it('does not request or present contact addresses offline', () => {
  mock.online = false;
  show('unit');
  expect(mock.rpc).not.toHaveBeenCalled();
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
});
