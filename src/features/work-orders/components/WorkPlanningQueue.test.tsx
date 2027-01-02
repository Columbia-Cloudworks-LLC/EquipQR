import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { type PlanningRow, useWorkPlanningQueue } from '../hooks/useWorkPlanningQueue';
import { WorkPlanningQueue } from './WorkPlanningQueue';

vi.mock('../hooks/useWorkPlanningQueue', () => ({
  PLANNING_PAGE_SIZE: 5,
  useWorkPlanningQueue: vi.fn(),
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'dispatcher' } }) }));

vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({
    timeZone: 'UTC',
    formatDate: (value: string) => value.slice(0, 10),
    formatDateTime: (value: string) => value.slice(0, 16).replace('T', ' '),
  }),
}));

const job: PlanningRow = {
  id: 'job-1', title: 'Service engine', equipment_name: 'Loader 8', has_pm: true,
  assignee_name: null, start_check_at: null, in_shop_since: null,
  assignee_id: null, scheduled_for: null, in_shop: false, created_date: '2026-12-15T12:00:00Z', visit_passed: false,
};
const result = {
  data: { rows: [job], total: 1, starts: 0 }, managedTeamsOnly: false, isError: false, isPending: false, refetch: vi.fn(),
};
const queue = vi.mocked(useWorkPlanningQueue);
const region = { name: 'Work needing planning' };
const button = (name: string) => screen.getByRole('button', { name });

function Location() {
  const location = useLocation();
  return <output data-testid="url">{location.pathname + location.search}</output>;
}

function JobDetail() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>Back</button>;
}

function renderQueue(path = '/dashboard') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Location />
      <Routes>
        <Route path="/dashboard" element={<WorkPlanningQueue onDashboard />} />
        <Route path="/dashboard/work-orders/:id" element={<JobDetail />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  queue.mockReturnValue(result);
});

it('starts compact, explains coverage and links to jobs with distinct planning reasons', () => {
  queue.mockReturnValue({
    ...result,
    data: {
      total: 3, starts: 1,
      rows: [
        { ...job, id: 'job-2', title: 'Replace hose', has_pm: false, assignee_id: 'tech',
          scheduled_for: '2026-12-18T10:00:00Z', visit_passed: true, start_check_at: '2026-12-18T10:00:00Z',
          assignee_name: 'Morgan Tech' },
        job,
        { ...job, id: 'job-3', title: 'Check brakes', has_pm: false, scheduled_for: '2027-01-30T12:00:00Z' },
      ],
    },
  });
  renderQueue();
  const notice = screen.getByRole('region', region);
  expect(notice).toHaveTextContent('3 jobs need planning');
  expect(notice).toHaveTextContent('All teams, including equipment without a team.');
  expect(notice).toHaveTextContent('1 start to confirm · 3 jobs need planning');
  expect(notice).toHaveTextContent('after 24 hours in the shop');
  expect(button('Review planning')).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(button('Review planning'));
  expect(button('Close planning')).toHaveAttribute('aria-expanded', 'true');
  expect(notice).toHaveTextContent('Starts to confirm come first.');
  const first = screen.getByRole('link', { name: job.title });
  expect(first).toHaveAttribute('href', '/dashboard/work-orders/job-1');
  expect(first).toHaveTextContent('Loader 8 · Created 2026-12-15');
  expect(first).toHaveTextContent('PM');
  expect(first).toHaveTextContent('Needs assignee');
  expect(first).toHaveTextContent('Needs visit');
  expect(first).not.toHaveTextContent('Visit time passed');
  const past = screen.getByRole('link', { name: 'Replace hose' });
  expect(past).toHaveTextContent('Visit time passed');
  expect(past).toHaveTextContent('Visit 2026-12-18 10:00 (UTC)');
  expect(past).toHaveTextContent('No start recorded');
  expect(past).toHaveTextContent('Assigned to Morgan Tech');
  expect(past).not.toHaveTextContent(/Needs|PM/);
  const future = screen.getByRole('link', { name: 'Check brakes' });
  expect(future).toHaveTextContent('Needs assignee');
  expect(future).not.toHaveTextContent(/Needs visit|Visit time passed/);
  expect(screen.queryByRole('navigation')).toBeNull();
  fireEvent.click(button('Close planning'));
  expect(screen.queryByRole('link')).toBeNull();
});

it('keeps the current planning page on Back and preserves unrelated filters', async () => {
  queue.mockImplementation(page => ({
    ...result, managedTeamsOnly: true,
    data: { total: 6, starts: 0, rows: page === 2 ? [{ ...job, id: 'last', title: 'Last job' }] : [job] },
  }));
  renderQueue('/dashboard?team=field&view=calendar');
  const notice = screen.getByRole('region', region);
  expect(notice).toHaveTextContent('Teams you manage.');
  expect(notice).not.toHaveTextContent('All teams');
  fireEvent.click(button('Review planning'));
  expect(button('Previous planning page')).toBeDisabled();
  fireEvent.click(button('Next planning page'));
  expect(queue).toHaveBeenCalledWith(2, true);
  expect(button('Next planning page')).toBeDisabled();
  expect(screen.getByText(/Oldest first/)).toHaveFocus();
  fireEvent.click(screen.getByRole('link', { name: 'Last job' }));
  expect(screen.getByTestId('url')).toHaveTextContent('/dashboard/work-orders/last');
  fireEvent.click(button('Back'));
  expect(await screen.findByRole('link', { name: 'Last job' })).toBeVisible();
  expect(screen.getByText('Page 2 of 2')).toBeVisible();
  fireEvent.click(button('Previous planning page'));
  expect(screen.getByRole('link', { name: job.title })).toBeVisible();
  fireEvent.click(button('Close planning'));
  expect(screen.getByTestId('url').textContent).toBe('/dashboard?team=field&view=calendar');
});

it('returns to page one if other dispatchers cleared the last page', async () => {
  queue.mockImplementation(page => page === 1 ? result : { ...result, data: { total: 1, starts: 0, rows: [] } });
  renderQueue('/dashboard?planning=3');
  expect(queue).toHaveBeenCalledWith(3, true);
  expect(await screen.findByRole('link', { name: job.title })).toBeVisible();
  expect(screen.getByRole('region', region)).toHaveTextContent('1 job needs planning');
  expect(queue).toHaveBeenLastCalledWith(1, true);
  expect(screen.getByTestId('url')).toHaveTextContent('planning=1');
});

it('gives a clear retry action without reporting a stale count', () => {
  queue.mockReturnValue({ ...result, isError: true });
  renderQueue('/dashboard?planning=1');
  const notice = screen.getByRole('region', region);
  expect(notice).toHaveTextContent('Could not load jobs needing planning.');
  expect(notice).not.toHaveTextContent('1 job needs planning');
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(button('Retry planning'));
  expect(result.refetch).toHaveBeenCalledOnce();
});

it('shows loading while a requested page is being fetched', () => {
  queue.mockReturnValue({ ...result, data: undefined, isPending: true });
  renderQueue('/dashboard?planning=2');
  expect(screen.getByRole('region', region)).toHaveTextContent('Loading jobs needing planning');
  expect(screen.queryByRole('link')).toBeNull();
});

it.each([undefined, { total: 0, starts: 0, rows: [] }])('stays hidden for disabled or empty queues (%j)', data => {
  queue.mockReturnValue({ ...result, data });
  renderQueue('/dashboard?planning=1');
  expect(screen.queryByRole('region', region)).toBeNull();
});

it('asks only for an assignee when the machine is in the shop', () => {
  queue.mockReturnValue({ ...result, data: { total: 1, starts: 0, rows: [{ ...job, in_shop: true }] } });
  renderQueue();
  fireEvent.click(button('Review planning'));
  const row = screen.getByRole('link', { name: job.title });
  expect(row).toHaveTextContent('In-shop work');
  expect(row).toHaveTextContent('Needs assignee');
  expect(row).not.toHaveTextContent('Needs visit');
  expect(row).not.toHaveTextContent('No start recorded');
});

it('signals unstarted shop work and still shows the full count when the due jobs span pages', () => {
  queue.mockReturnValue({ ...result, data: { total: 11, starts: 7, rows: [{
    ...job, assignee_id: 'dispatcher', in_shop: true, in_shop_since: '2027-01-01T09:00:00Z',
    start_check_at: '2027-01-02T09:00:00Z',
  }] } });
  renderQueue('/dashboard?planning=2');
  const notice = screen.getByRole('region', region);
  expect(notice).toHaveTextContent('7 starts to confirm · 11 jobs need planning');
  expect(notice).toHaveTextContent('Check pages 1–2 for missing starts.');
  const row = screen.getByRole('link', { name: job.title });
  expect(row).toHaveTextContent('In shop since 2027-01-01 09:00 (UTC)');
  expect(row).toHaveTextContent('Assigned to you');
  expect(row).toHaveTextContent('No start recorded');
  expect(row).not.toHaveTextContent(/Visit time passed|Needs visit|Needs assignee/);
});
