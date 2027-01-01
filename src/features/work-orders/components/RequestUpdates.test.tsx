import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { createWorkOrderFixture } from '../utils/createWorkOrderFixture';
import RequestUpdates from './RequestUpdates';

const { read, write, eq } = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), eq: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq }) }),
    rpc: write,
  },
}));
vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({ timeZone: 'America/Chicago', formatDateTime: (s: string) => s }),
}));

const sortByDate = vi.fn();
const order = createWorkOrderFixture({ title: '[PM request] 500 hours', due_date: '2032-04-16' });
function show(staff: boolean, userId: string, locked = false, status: typeof order.status = 'submitted') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <RequestUpdates order={{ ...order, status }} userId={userId} staff={staff} locked={locked} />
    </QueryClientProvider>,
  );
  return { ...view, client };
}

beforeEach(() => {
  vi.clearAllMocks();
  eq.mockImplementation(() => ({ eq, order: sortByDate }));
  sortByDate.mockImplementation(() => ({ order: read }));
  read.mockResolvedValue({ data: [], error: null });
  write.mockResolvedValue({ data: true, error: null });
});

it('displays a received PM and no appointment for a deadline alone', async () => {
  show(false, order.created_by);
  expect(screen.getByText('Request received')).toBeVisible();
  expect(screen.getByText(/still needs to choose a checklist/i)).toBeVisible();
  expect(screen.queryByText(/Work scheduled for/i)).toBeNull();
  expect(screen.queryByText('Post shop update')).toBeNull();
  await waitFor(() => expect(read).toHaveBeenCalled());
  expect(eq).toHaveBeenCalledWith('organization_id', order.organization_id);
  expect(eq).toHaveBeenCalledWith('work_order_id', order.id);
  expect(sortByDate).toHaveBeenCalledWith('created_at', { ascending: false });
  expect(read).toHaveBeenCalledWith('id', { ascending: false });
  expect(write).not.toHaveBeenCalled();
});

it('acknowledges an actual staff view once and skips self-views and locked work', async () => {
  const author = show(true, order.created_by, false, 'accepted');
  const closed = show(true, 'staff', true, 'assigned');
  show(true, 'staff', false, 'assigned');
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1), { timeout: 2500 });
  expect(write).toHaveBeenCalledWith('record_work_order_milestone', expect.objectContaining({
    p_milestone: 'viewed', p_work_order_id: order.id, p_organization_id: order.organization_id,
  }));
  expect(closed.container).not.toHaveTextContent('Post shop update');
  expect(author.container).toHaveTextContent('Post shop update');
});

it('records a submitted request opening but requires acceptance before scheduling or sharing parts updates', async () => {
  show(true, 'staff');
  expect(screen.getByText(/needs acceptance before you can share/i)).toBeVisible();
  expect(screen.getByText(/If Accept is unavailable, ask a shop owner or admin to accept it/i)).toBeVisible();
  expect(screen.queryByText('Post shop update')).toBeNull();
  await waitFor(() => expect(write).toHaveBeenCalledWith('record_work_order_milestone', expect.objectContaining({
    p_milestone: 'viewed', p_work_order_id: order.id,
  })), { timeout: 2500 });
  expect(write).toHaveBeenCalledTimes(1);
});

it('requires a future visit time and persists the displayed time zone', async () => {
  const { client } = show(true, order.created_by, false, 'accepted');
  const planning = ['work-orders', order.organization_id, 'paged', 'planning', 'dispatcher', true, [], 2];
  client.setQueryData(planning, 1);
  const calendar = ['team-based-work-orders', order.organization_id, 'tech'];
  client.setQueryData(calendar, 1);
  fireEvent.click(screen.getByText('Post shop update'));
  fireEvent.click(screen.getByText('Work scheduled'));
  const submit = screen.getByText('Share update');
  expect(submit).toBeDisabled();
  const date = screen.getByLabelText(/Scheduled start/);
  fireEvent.change(date, { target: { value: '2000-04-16T08:30' } });
  expect(submit).toBeDisabled();
  fireEvent.change(date, { target: { value: '2032-04-16T08:30' } });
  fireEvent.click(submit);
  await waitFor(() => expect(write).toHaveBeenCalledWith('record_work_order_milestone', expect.objectContaining({
    p_milestone: 'scheduled', p_scheduled_for: '2032-04-16T13:30:00.000Z',
  })));
  await waitFor(() => expect(client.getQueryState(planning)?.isInvalidated).toBe(true));
  expect(client.getQueryState(calendar)?.isInvalidated).toBe(true);
});

it('keeps part orders and waiting distinct and never confirms a failed update', async () => {
  write.mockResolvedValue({ error: new Error('Unavailable') });
  show(true, order.created_by, false, 'assigned');
  fireEvent.click(screen.getByText('Post shop update'));
  expect(screen.getByText('Part ordered')).toBeVisible();
  fireEvent.click(screen.getByText('Waiting for a part'));
  fireEvent.click(screen.getByText('Share update'));
  expect(await screen.findByText(/could not be confirmed/)).toBeVisible();
  expect(write).toHaveBeenCalledWith('record_work_order_milestone', expect.objectContaining({
    p_milestone: 'waiting_for_part', p_scheduled_for: undefined,
  }));
  expect(screen.getByText('Request received')).toBeVisible();
});

it('shares an in-shop decision without inventing a visit and refreshes planning', async () => {
  const { client } = show(true, order.created_by, false, 'assigned');
  const planning = ['work-orders', order.organization_id, 'paged', 'planning', 'dispatcher', true, [], 2];
  client.setQueryData(planning, 1);
  const calendar = ['team-based-work-orders', order.organization_id, 'tech'];
  client.setQueryData(calendar, 1);
  fireEvent.click(screen.getByText('Post shop update'));
  fireEvent.click(screen.getByText('In-shop work'));
  expect(screen.getByText(/replaces any planned visit/)).toBeVisible();
  expect(screen.queryByLabelText(/Scheduled start/)).toBeNull();
  fireEvent.click(screen.getByText('Share update'));
  await waitFor(() => expect(write).toHaveBeenCalledWith('record_work_order_milestone', expect.objectContaining({
    p_milestone: 'in_shop', p_scheduled_for: undefined,
  })));
  await waitFor(() => expect(client.getQueryState(planning)?.isInvalidated).toBe(true));
  expect(client.getQueryState(calendar)?.isInvalidated).toBe(true);
});

const ordered = { id: 'ordered', milestone: 'part_ordered', scheduled_for: null, created_at: '2032-02-01T00:00:00Z' };
const received = { ...ordered, id: 'received', milestone: 'parts_received', created_at: '2032-02-08T00:00:00Z' };

it('offers a receipt only for an outstanding order or wait and refreshes dispatch after sharing it', async () => {
  read.mockResolvedValue({ data: [
    { ...ordered, id: 'scheduled', milestone: 'scheduled', scheduled_for: '2032-02-05T11:00:00Z' },
    ordered,
  ], error: null });
  const { client } = show(true, order.created_by, false, 'on_hold');
  const key = ['work-orders', order.organization_id, 'paged', 'follow-up', 'dispatcher', true, [], 2];
  client.setQueryData(key, 1);
  expect(await screen.findByText(/When all the parts arrive/)).toBeVisible();
  fireEvent.click(screen.getByText('Post shop update'));
  fireEvent.click(screen.getByRole('button', { name: 'Parts received' }));
  expect(screen.getByText(/Resume a held job separately/)).toBeVisible();
  read.mockResolvedValue({ data: [received, ordered], error: null });
  fireEvent.click(screen.getByText('Share update'));
  await waitFor(() => expect(write).toHaveBeenCalledWith('record_work_order_milestone', expect.objectContaining({
    p_milestone: 'parts_received', p_work_order_id: order.id, p_scheduled_for: undefined,
  })));
  await waitFor(() => expect(client.getQueryState(key)?.isInvalidated).toBe(true));
  fireEvent.click(await screen.findByText('Post shop update'));
  expect(screen.queryByRole('button', { name: 'Parts received' })).toBeNull();
});

it('shows the requestor a receipt without shop-only controls or changes to the hold', async () => {
  read.mockResolvedValue({ data: [received, ordered], error: null });
  show(false, order.created_by, false, 'on_hold');
  expect(await screen.findByText('Parts received')).toBeVisible();
  expect(screen.queryByText('Post shop update')).toBeNull();
  expect(write).not.toHaveBeenCalled();
});

const firstVisit = {
  id: '00000000-0000-0000-0000-000000000004', milestone: 'scheduled',
  created_at: '2032-03-10T11:00:00Z', scheduled_for: '2032-04-10T11:30:00Z',
};
const rebook = { ...firstVisit, id: '00000000-0000-0000-0000-000000000005', scheduled_for: '2032-04-16T15:30:00Z' };

it('keeps the latest confirmed visit above newer parts updates and preserves the equal-time ID order', async () => {
  read.mockResolvedValue({ data: [
    { ...ordered, created_at: '2032-03-11T01:00:00Z' }, rebook, firstVisit,
  ], error: null });
  show(true, order.created_by, false, 'assigned');
  expect(await screen.findByText('Current visit')).toBeVisible();
  expect(screen.getByText(rebook.scheduled_for)).toBeVisible();
  expect(screen.getByText('Part ordered')).toBeVisible();
  expect(screen.queryByText('No start recorded')).toBeNull();
  const events = screen.getAllByRole('listitem', { hidden: true });
  expect(events[0]).toHaveTextContent(rebook.scheduled_for);
  expect(events[1]).toHaveTextContent(firstVisit.scheduled_for);
  expect(write).not.toHaveBeenCalled();
});

it('reads past a full page of parts history to find the current visit', async () => {
  const range = vi.fn().mockResolvedValue({ data: [rebook], error: null });
  read.mockReturnValueOnce({ data: [{ ...ordered, created_at: '2032-03-12T11:00:00Z' }], error: null, count: 2, range });
  show(false, order.created_by, false, 'assigned');
  expect(await screen.findByText(rebook.scheduled_for)).toBeVisible();
  expect(range).toHaveBeenCalledWith(1, 1);
  expect(screen.getByText('Part ordered')).toBeVisible();
  expect(write).not.toHaveBeenCalled();
});

it('replaces the earlier visit with the latest in-shop plan and keeps the old booking in history', async () => {
  read.mockResolvedValue({ data: [
    { ...rebook, milestone: 'in_shop', scheduled_for: null }, firstVisit,
  ], error: null });
  show(true, order.created_by, false, 'assigned');
  expect(await screen.findByText('In-shop work · No visit needed')).toBeVisible();
  expect(screen.queryByText('Current visit')).toBeNull();
  expect(screen.getByText('Work scheduled for ' + firstVisit.scheduled_for)).not.toBeVisible();
  expect(screen.getByText('Post shop update')).toBeEnabled();
});

it('only flags a passed visit while still awaiting a start', async () => {
  const past = { ...firstVisit, created_at: '2025-01-01T10:00:00Z', scheduled_for: '2025-01-02T10:00:00Z' };
  read.mockResolvedValue({ data: [past], error: null });
  const view = show(true, order.created_by, false, 'accepted');
  expect(await screen.findByText('No start recorded')).toBeVisible();
  view.unmount();
  show(true, order.created_by, false, 'in_progress');
  expect(await screen.findByText('Current visit')).toBeVisible();
  expect(screen.queryByText('No start recorded')).toBeNull();
});
