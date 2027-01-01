import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { beforeEach, expect, it, vi } from 'vitest';
import { AuthContext } from '@/contexts/AuthContext';
import { SimpleOrganizationContext } from '@/contexts/SimpleOrganizationContext';
import { personas } from '@vitest-harness/fixtures/personas';
import { createMockAuthForPersona, createMockSimpleOrgForPersona } from '@vitest-harness/utils/mock-provider-values';
import { type FollowUpRow, useWorkFollowUpQueue } from '../hooks/useWorkFollowUpQueue';
import { WorkFollowUpQueue } from './WorkFollowUpQueue';

vi.mock('../hooks/useWorkFollowUpQueue', () => ({
  FOLLOW_UP_PAGE_SIZE: 5,
  useWorkFollowUpQueue: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({
    timeZone: 'America/Chicago',
    formatDate: (value: string) => value.slice(0, 10),
    formatDateTime: (value: string) => value,
  }),
}));

const job: FollowUpRow = {
  id: 'job-1', title: 'Inspect valve', equipment_name: 'Loader 8', assignee_id: null, has_pm: true,
  on_hold: true, progress_review: false, parts_state: 'waiting_for_part', since_at: '2026-12-15T12:00:00Z', since_estimated: false,
  next_check_at: null, needs_check: true, follow_up_key: 'first',
};
const future: FollowUpRow = {
  ...job, id: 'job-2', title: 'New pump', parts_state: 'part_ordered', has_pm: false, on_hold: false,
  assignee_id: 'tech', needs_check: false, next_check_at: '2032-04-16T13:30:00.000Z', follow_up_key: 'second',
};

const queue = vi.mocked(useWorkFollowUpQueue);
const result = {
  data: { rows: [job], total: 1, due: 1 }, managedTeamsOnly: false, isError: false, isPending: false,
  refetch: vi.fn(), saveCheck: vi.fn<ReturnType<typeof useWorkFollowUpQueue>['saveCheck']>(),
};

const region = { name: 'Work order follow-ups' };
const button = (name: string) => screen.getByRole('button', { name });
const input = () => screen.getByLabelText('Next check (America/Chicago)');
const setTime = (value: string) => fireEvent.change(input(), { target: { value } });
const openEditor = () => fireEvent.click(button('Set next check for Inspect valve on Loader 8'));

function Location() {
  return <output data-testid="query">{useLocation().search}</output>;
}

function OwnerQueue({ memberCount = 2 }: { memberCount?: number }) {
  const shop = createMockSimpleOrgForPersona(personas.owner);
  if (!shop.currentOrganization) throw new Error('Missing owner shop');
  shop.currentOrganization.memberCount = memberCount;
  return (
    <AuthContext.Provider value={createMockAuthForPersona(personas.owner)}>
      <SimpleOrganizationContext.Provider value={shop}>
        <WorkFollowUpQueue onDashboard />
      </SimpleOrganizationContext.Provider>
    </AuthContext.Provider>
  );
}

function show(path = '/dashboard?followUp=1', memberCount = 2) {
  return render(<OwnerQueue memberCount={memberCount} />, {
    wrapper: ({ children }) => <MemoryRouter initialEntries={[path]}>{children}<Location /></MemoryRouter>,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  result.saveCheck.mockReset().mockResolvedValue(undefined);
  queue.mockReturnValue(result);
});

it('keeps holds, open parts orders and later checks visible with separate action cues', () => {
  const rows = [
    job,
    { ...job, id: 'job-3', title: 'Return to site', parts_state: 'parts_received', since_estimated: true },
    { ...job, id: 'job-4', title: 'Inspect tires', parts_state: null, next_check_at: '2026-12-16T12:00:00Z' },
    future,
  ];
  queue.mockReturnValue({ ...result, data: { rows, total: 4, due: 3 } });
  show('/dashboard');
  const notice = screen.getByRole('region', region);
  expect(notice).toHaveTextContent('3 of 4 jobs need follow-up');
  expect(notice).toHaveTextContent('All teams, including equipment without a team.');
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(button('Review follow-ups'));
  expect(notice).toHaveTextContent('post Parts received to clear a parts wait. Resume a held job separately.');
  const held = screen.getByRole('link', { name: job.title });
  expect(held).toHaveAttribute('href', '/dashboard/work-orders/job-1');
  expect(held).toHaveTextContent('Loader 8 · Since 2026-12-15');
  expect(held).toHaveTextContent('Waiting for a part');
  expect(held).toHaveTextContent('On hold');
  expect(held).toHaveTextContent('PM');
  expect(held).toHaveTextContent('Unassigned');
  const received = screen.getByRole('link', { name: 'Return to site' });
  expect(received).toHaveTextContent('Parts received');
  expect(received).toHaveTextContent('On hold');
  expect(received).toHaveTextContent('Job created 2026-12-15');
  expect(received).not.toHaveTextContent('Since');
  const ordered = screen.getByRole('link', { name: future.title });
  expect(ordered).toHaveTextContent('Part ordered');
  expect(ordered).not.toHaveTextContent(/On hold|Unassigned|PM|Check progress|In progress/);
  expect(within(notice).getAllByText('No check set')).toHaveLength(2);
  expect(screen.getByText('Check due')).toBeVisible();
  expect(screen.getByText('Next check')).toBeVisible();
  expect(result.saveCheck).not.toHaveBeenCalled();
});

it('explains the 24-hour review and identifies the technician even without a hold or parts order', () => {
  const technician = 'Alex ' + 'Longname'.repeat(16);
  const progress = {
    ...job, on_hold: false, parts_state: null, has_pm: false, progress_review: true,
    assignee_id: 'tech', assignee_name: '  ' + technician + '  ',
  };
  queue.mockReturnValue({ ...result, data: { rows: [progress], total: 1, due: 1 } });
  show('/dashboard');
  const notice = screen.getByRole('region', region);
  expect(notice).toHaveTextContent('24 hours after starting or resuming');
  fireEvent.click(button('Review follow-ups'));
  expect(notice).toHaveTextContent('Ask the technician for an update or assign one.');
  const link = screen.getByRole('link', { name: job.title });
  expect(link).toHaveTextContent('In progress');
  expect(link).toHaveTextContent('Check progress');
  expect(link).not.toHaveTextContent(/On hold|Waiting for a part|Unassigned/);
  expect(within(link).getByTitle(technician)).toHaveClass('truncate');
  expect(link).toHaveAccessibleDescription(/Assigned to Alex Longname/);
  openEditor();
  expect(screen.getByRole('form')).toHaveTextContent('Private to the shop.');
});

it('keeps self-assigned work and its private draft visible as a solo shop gains a teammate', async () => {
  const progress = {
    ...job, on_hold: false, parts_state: null, progress_review: true,
    assignee_id: personas.owner.id, assignee_name: null,
  };
  queue.mockReturnValue({ ...result, data: { rows: [progress], total: 1, due: 1 } });
  const view = show('/dashboard?followUp=1', 1);
  const notice = screen.getByRole('region', region);
  expect(notice).toHaveTextContent('Your shop.');
  expect(notice).toHaveTextContent('Check your progress. Update the job or set a private check here.');
  expect(notice).not.toHaveTextContent(/All teams|Ask the technician|assign one/);
  const link = screen.getByRole('link', { name: job.title });
  expect(link).toHaveTextContent('Assigned to you');
  expect(link).toHaveTextContent('Check progress');
  openEditor();
  setTime('2032-04-16T08:30');

  view.rerender(<OwnerQueue memberCount={2} />);
  expect(notice).toHaveTextContent('All teams, including equipment without a team.');
  expect(notice).not.toHaveTextContent('Your shop.');
  expect(link).toHaveTextContent('Assigned to you');
  expect(input()).toHaveValue('2032-04-16T08:30');
  expect(result.saveCheck).not.toHaveBeenCalled();

  view.rerender(<OwnerQueue memberCount={1} />);
  expect(notice).toHaveTextContent('Your shop.');
  expect(input()).toHaveValue('2032-04-16T08:30');
  fireEvent.click(button('Save check'));
  await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
  expect(result.saveCheck).toHaveBeenCalledWith(progress, '2032-04-16T13:30:00.000Z');
});

it('uses the actual assignment, even when only the owner remains in the shop', () => {
  const rows = [
    { ...job, assignee_name: personas.owner.name },
    { ...future, assignee_id: 'former-technician', assignee_name: 'Previous technician' },
  ];
  queue.mockReturnValue({ ...result, data: { rows, total: 2, due: 1 } });
  show('/dashboard/work-orders?followUp=1', 1);
  expect(screen.getByRole('link', { name: job.title })).toHaveTextContent('Unassigned');
  expect(screen.getByRole('link', { name: future.title })).toHaveTextContent('Assigned to Previous technician');
  expect(screen.getByRole('region', region)).not.toHaveTextContent('Assigned to you');
});

it('combines a parts wait and progress review in one row and preserves the private check', () => {
  const progress = { ...future, progress_review: true, assignee_name: null };
  queue.mockReturnValue({ ...result, data: { rows: [progress], total: 1, due: 0 } });
  show();
  const notice = screen.getByRole('region', region);
  expect(within(notice).getAllByRole('listitem')).toHaveLength(1);
  expect(within(notice).getAllByRole('link')).toHaveLength(1);
  expect(notice).toHaveTextContent('1 job · Check scheduled');
  const link = screen.getByRole('link', { name: future.title });
  expect(link).toHaveTextContent('Part ordered');
  expect(link).toHaveTextContent('Check progress');
  expect(link).toHaveTextContent('Assigned');
  expect(link).not.toHaveTextContent('Unassigned');
  fireEvent.click(button('Change next check for New pump on Loader 8'));
  expect(input()).toHaveValue('2032-04-16T08:30');
});

it('distinguishes a creation-based review from a known start and never guesses the technician', () => {
  const estimated = {
    ...job, on_hold: false, parts_state: null, progress_review: true, since_estimated: true,
    assignee_id: null, assignee_name: 'Previous technician',
  };
  queue.mockReturnValue({ ...result, data: { rows: [estimated], total: 1, due: 1 } });
  show();
  const link = screen.getByRole('link', { name: job.title });
  expect(link).toHaveTextContent('Job created 2026-12-15');
  expect(link).toHaveTextContent('In progress (start unknown)');
  expect(link).toHaveTextContent('Unassigned');
  expect(link).not.toHaveTextContent(/Since|Previous technician/);
});

it('keeps a manager’s scheduled checks visible even with no checks due', () => {
  queue.mockReturnValue({ ...result, managedTeamsOnly: true, data: { rows: [future], total: 1, due: 0 } });
  show();
  const notice = screen.getByRole('region', region);
  expect(notice).toHaveTextContent('1 job · Check scheduled');
  expect(notice).toHaveTextContent('Teams you manage.');
  expect(notice).not.toHaveTextContent('All teams');
  expect(screen.getByRole('link', { name: future.title })).toBeVisible();
});

it('converts a future time in the displayed zone and rejects past and nonexistent times', async () => {
  show();
  openEditor();
  const save = button('Save check');
  expect(input()).toHaveFocus();
  expect(screen.getByRole('form')).toHaveTextContent('Private to the shop.');
  expect(screen.getByRole('form')).toHaveTextContent('sends no customer notification');
  expect(save).toBeDisabled();
  setTime('2000-04-16T08:30');
  expect(save).toBeDisabled();
  setTime('2032-03-14T02:30');
  expect(save).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('America/Chicago');
  expect(result.saveCheck).not.toHaveBeenCalled();
  setTime('2032-04-16T08:30');
  fireEvent.click(save);
  expect(result.saveCheck).toHaveBeenCalledWith(job, '2032-04-16T13:30:00.000Z');
  await waitFor(() => {
    expect(screen.queryByRole('form')).toBeNull();
    expect(button('Set next check for Inspect valve on Loader 8')).toHaveFocus();
  });
  expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('Next check saved for Loader 8'));
});

it('explains when a valid check time expires before the dispatcher saves', () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2032-04-16T13:29:59Z'));
  try {
    show();
    openEditor();
    setTime('2032-04-16T08:30');
    const save = button('Save check');
    expect(save).toBeEnabled();
    now.mockReturnValue(Date.parse('2032-04-16T13:30:00Z'));
    fireEvent.click(save);
    expect(result.saveCheck).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a future date and time in America/Chicago.');
    expect(save).toBeDisabled();
    setTime('2032-04-16T08:31');
    expect(save).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  } finally {
    now.mockRestore();
  }
});

it('prefills an existing time, permits cancel, and retries removing a check explicitly', async () => {
  queue.mockReturnValue({ ...result, data: { rows: [future], total: 1, due: 0 } });
  result.saveCheck.mockRejectedValueOnce(new Error('Offline'));
  show();
  const change = button('Change next check for New pump on Loader 8');
  fireEvent.click(change);
  expect(input()).toHaveValue('2032-04-16T08:30');
  fireEvent.click(button('Cancel'));
  expect(result.saveCheck).not.toHaveBeenCalled();
  fireEvent.click(change);
  fireEvent.click(button('Remove check'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Review the latest job details and retry.');
  expect(toast.success).not.toHaveBeenCalled();
  fireEvent.click(button('Retry removal'));
  await waitFor(() => expect(screen.queryByRole('form')).toBeNull());
  expect(result.saveCheck).toHaveBeenCalledTimes(2);
  expect(result.saveCheck).toHaveBeenLastCalledWith(future, null);
  expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('Check removed'));
});

it('keeps a failed draft but blocks a stale write when a different wait replaces the one reviewed', async () => {
  result.saveCheck.mockRejectedValueOnce(new Error('Unavailable'));
  const view = show();
  openEditor();
  setTime('2032-04-16T08:30');
  fireEvent.click(button('Save check'));
  expect(await screen.findByRole('button', { name: 'Retry save' })).toBeEnabled();
  expect(input()).toHaveValue('2032-04-16T08:30');
  queue.mockReturnValue({ ...result, data: { rows: [{ ...job, follow_up_key: 'new-wait' }], total: 1, due: 1 } });
  view.rerender(<OwnerQueue />);
  expect(screen.getByRole('alert')).toHaveTextContent('This job changed.');
  expect(button('Retry save')).toBeDisabled();
  expect(input()).toBeDisabled();
  expect(result.saveCheck).toHaveBeenCalledOnce();
});

it('leaves planning and team filters intact and recovers an emptied last page', async () => {
  queue.mockImplementation(page => page === 1 ? result : { ...result, data: { rows: [], total: 1, due: 1 } });
  show('/dashboard?team=field&planning=2&followUp=3');
  expect(queue).toHaveBeenCalledWith(3, true);
  expect(await screen.findByRole('link', { name: job.title })).toBeVisible();
  expect(queue).toHaveBeenLastCalledWith(1, true);
  fireEvent.click(button('Close follow-ups'));
  expect(screen.getByTestId('query')).toHaveTextContent('?team=field&planning=2');
});

it('allows the dispatcher to page through scheduled jobs', () => {
  queue.mockImplementation(page => ({
    ...result, data: { rows: page === 1 ? [job] : [future], total: 6, due: 1 },
  }));
  show();
  expect(button('Previous follow-up page')).toBeDisabled();
  fireEvent.click(button('Next follow-up page'));
  expect(queue).toHaveBeenCalledWith(2, true);
  expect(screen.getByTestId('query')).toHaveTextContent('?followUp=2');
  expect(button('Next follow-up page')).toBeDisabled();
  expect(screen.getByRole('link', { name: future.title })).toBeVisible();
});

it('offers retry instead of stale job details after a load failure', () => {
  queue.mockReturnValue({ ...result, isError: true });
  show();
  expect(screen.getByRole('region', region)).toHaveTextContent('Could not load work order follow-ups.');
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(button('Retry follow-ups'));
  expect(result.refetch).toHaveBeenCalledOnce();
});

it.each([undefined, { rows: [], total: 0, due: 0 }])('hides disabled or empty queues (%j)', data => {
  queue.mockReturnValue({ ...result, data });
  show();
  expect(screen.queryByRole('region', region)).toBeNull();
});
