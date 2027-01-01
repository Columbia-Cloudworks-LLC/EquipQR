import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { workOrders } from '@/lib/queryKeys';
import { isDashboardQuery } from '@/lib/queryKeys/dashboard';
import { OfficeReview } from './OfficeReview';
import { WorkOfficeQueue } from './WorkOfficeQueue';

const { state, query, from, rpc, paperwork } = vi.hoisted(() => {
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn(), maybeSingle: vi.fn(),
  };
  return {
    state: { userRole: 'owner', userStatus: 'active', isSupportAccess: false, online: true, user: 'actor', org: 'shop' },
    query, from: vi.fn(() => query), rpc: vi.fn(), paperwork: vi.fn(),
  };
});
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from, rpc } }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'shop', ...state }, isLoading: false }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'actor' } }) }));
vi.mock('@/hooks/useBrowserOnline', () => ({ useBrowserOnline: () => state.online }));
vi.mock('@/hooks/useUnifiedPermissions', () => ({
  useUnifiedPermissions: () => ({ context: { userId: state.user, organizationId: state.org, userRole: state.userRole } }),
}));
vi.mock('@/features/finished-paperwork/usePaperworkAccess', () => ({ usePaperworkAccess: paperwork }));
vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({ formatDate: (value: string) => value.slice(0, 10), formatDateTime: (value: string) => value }),
}));

const job = {
  organization_id: 'shop', id: 'job', title: 'Service loader', equipment_name: 'Loader 8',
  completed_at: '2026-01-02T12:00:00Z', has_pm: true, needs_attention: true, needs_review: true, needs_delivery: true,
  needs_review_count: 3, needs_delivery_count: 6, review_key: 'version1',
};
const reviewed = {
  ...job, review_key: 'version2', needs_review: false, reviewed_at: '2026-01-07T12:00:00Z', reviewed_by_name: 'Alex',
};
const draft = {
  ...job, invoice_linked: true, invoice_status: 'draft', quickbooks_invoice_environment: 'sandbox', quickbooks_invoice_id: '72',
};
const role = { name: 'Completed work' };
const detail = <OfficeReview org="shop" job="job" open />;
const save = () => screen.getByRole('button', { name: 'Save review' });
const choose = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));

function Path() {
  return <output data-testid="query">{useLocation().search}</output>;
}

function show(content = detail, path = '/dashboard') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}><Path />{content}</MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state, { userRole: 'owner', userStatus: 'active', isSupportAccess: false, online: true, user: 'actor', org: 'shop' });
  query.range.mockResolvedValue({ data: [job], count: 6 });
  query.maybeSingle.mockResolvedValue({ data: job });
  rpc.mockResolvedValue({ data: true });
  paperwork.mockReturnValue({ data: true });
});

it.each([
  { userRole: 'member' }, { userRole: 'technician' }, { userRole: 'manager' }, { userRole: 'requestor' },
  { userStatus: 'inactive' }, { isSupportAccess: true }, { user: 'previous' }, { org: 'different' },
])('does not request or reveal office data to an unauthorized session %o', access => {
  Object.assign(state, access);
  show(<><WorkOfficeQueue />{detail}</>);
  expect(from).not.toHaveBeenCalled();
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
});

it('prevents review of a different shop and prevents an office read when offline', () => {
  show(<OfficeReview org="different" job="job" open />);
  state.online = false;
  show(<><WorkOfficeQueue />{detail}</>);
  expect(from).not.toHaveBeenCalled();
  expect(screen.getByText('Reconnect to review this job.')).toBeVisible();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('pages across all teams in completion order while retaining the calendar, selected team and all other filters', async () => {
  state.userRole = 'admin';
  const filters = '?view=calendar&status=active&team=crew&planning=2';
  const client = show(<WorkOfficeQueue />, '/dashboard/work-orders' + filters);
  const notice = await screen.findByRole('region', role);
  expect(notice).toHaveTextContent('6 completed jobs need attention');
  expect(notice).toHaveTextContent('3 to review · 6 awaiting invoice delivery');
  expect(notice).toHaveTextContent('All teams, including equipment without a team.');
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(query.eq.mock.calls).toEqual([['organization_id', 'shop'], ['needs_attention', true]]);
  expect(query.order.mock.calls).toEqual([['completed_at', { ascending: true }], ['id', { ascending: true }]]);
  expect(query.range).toHaveBeenCalledWith(0, 4);
  expect(query.select).toHaveBeenCalledWith(expect.not.stringContaining('decision_note'), { count: 'exact' });
  const key = [...workOrders.billing('shop'), 'queue', 'actor', 1];
  expect(client.getQueryData(key)).toBeDefined();
  expect(isDashboardQuery(key, 'shop')).toBe(true);
  expect(isDashboardQuery(key, 'other')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Review completed work' }));
  expect(screen.getByRole('link', { name: 'Service loader' })).toHaveAttribute('href', '/dashboard/work-orders/job?billing=review');
  expect(screen.getByText('PM')).toBeVisible();
  expect(screen.getByText('Invoice needed')).toBeVisible();
  query.range.mockResolvedValue({ count: 6, data: [{ ...draft, needs_review: false, needs_review_count: 0 }] });
  fireEvent.click(screen.getByRole('button', { name: 'Next billing page' }));
  expect(await screen.findByText('Draft · Send invoice')).toBeVisible();
  expect(screen.getByText('Page 2 of 2')).toBeVisible();
  expect(notice).toHaveTextContent('0 to review · 6 awaiting invoice delivery');
  expect(query.range).toHaveBeenCalledWith(5, 9);
  expect(screen.getByTestId('query')).toHaveTextContent(filters + '&billing=2');
  fireEvent.click(screen.getByRole('button', { name: 'Hide completed work' }));
  expect(screen.getByTestId('query').textContent).toBe(filters);
});

it('recovers after the last job on a later page is handled elsewhere', async () => {
  query.range.mockResolvedValueOnce({ error: { code: 'PGRST103' } });
  show(<WorkOfficeQueue />, '/dashboard?billing=9');
  expect(await screen.findByText('Page 1 of 2')).toBeVisible();
  expect(screen.getByTestId('query')).toHaveTextContent('?billing=1');
});

it('shows a retry instead of guessing incomplete counts, and hides a confirmed empty queue', async () => {
  query.range.mockResolvedValueOnce({ count: 6, data: [{ ...job, needs_delivery_count: null }] })
    .mockResolvedValue({ count: 0, data: [] });
  show(<WorkOfficeQueue onDashboard />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry completed work' }));
  await waitFor(() => expect(screen.queryByRole('region', role)).not.toBeInTheDocument());
  expect(query.range).toHaveBeenCalledTimes(2);
});

it('keeps the job waiting for an invoice after review and refreshes active office counts', async () => {
  show(<><WorkOfficeQueue />{detail}</>);
  await screen.findByRole('button', { name: 'Save review' });
  expect(save()).toBeDisabled();
  expect(paperwork).not.toHaveBeenCalled();
  choose('Reviewed · Invoice still needed');
  expect(rpc).not.toHaveBeenCalled();
  query.maybeSingle.mockResolvedValue({ data: reviewed });
  query.range.mockResolvedValue({ data: [{ ...reviewed, needs_review_count: 0, needs_delivery_count: 1 }], count: 1 });
  fireEvent.click(save());
  expect(await screen.findByText('Office review saved.')).toBeVisible();
  expect(rpc).toHaveBeenCalledWith('record_work_order_office_review', {
    p_organization_id: 'shop', p_work_order_id: 'job', p_review_key: 'version1', p_action: 'reviewed', p_note: undefined,
  });
  expect(screen.getByText(/Reviewed by Alex/)).toBeVisible();
  expect(screen.getByRole('region', role)).toHaveTextContent('0 to review · 1 awaiting invoice delivery');
  expect(screen.getByText('Awaiting invoice delivery')).toBeVisible();
});

it.each([
  ['No customer invoice', 'Reason', 'no_invoice'],
  ['Invoice sent manually', 'Invoice reference', 'sent_elsewhere'],
])('requires a private, trimmed reference for %s and allows an explicit correction', async (label, field, action) => {
  show();
  await screen.findByRole('button', { name: 'Save review' });
  choose(label);
  const note = screen.getByRole('textbox', { name: field });
  expect(note).toHaveAttribute('maxlength', '300');
  fireEvent.change(note, { target: { value: '  ' } });
  expect(save()).toBeDisabled();
  fireEvent.change(note, { target: { value: '  REF-123  ' } });
  query.maybeSingle.mockResolvedValue({ data: {
    ...reviewed, decision: action, decision_note: 'REF-123', needs_delivery: false, needs_attention: false,
  } });
  fireEvent.click(save());
  expect(await screen.findByText('Office review saved.')).toBeVisible();
  expect(rpc).toHaveBeenCalledWith('record_work_order_office_review', expect.objectContaining({ p_action: action, p_note: 'REF-123' }));
  expect(screen.getByText(field + ' · REF-123')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Correct review' }));
  choose('Reopen review');
  expect(screen.getByText(/clear any manual decision/)).toBeVisible();
  choose('Return to awaiting invoice');
  query.maybeSingle.mockResolvedValue({ data: { ...reviewed, review_key: 'version3' } });
  fireEvent.click(save());
  expect(await screen.findByText('Awaiting invoice delivery')).toBeVisible();
  expect(rpc).toHaveBeenLastCalledWith('record_work_order_office_review', expect.objectContaining({
    p_action: 'clear_decision', p_review_key: 'version2',
  }));
});

it('distinguishes exports from proof of delivery and never suggests another invoice for a confirmed delivery', async () => {
  query.maybeSingle.mockResolvedValue({ data: draft });
  const client = show();
  expect(await screen.findByText(/Exporting alone does not send it/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'View invoice in QuickBooks' })).toHaveAttribute('href', expect.stringContaining('72'));
  query.maybeSingle.mockResolvedValue({ data: { ...draft, review_key: 'current', needs_delivery: false, delivery_confirmed: true } });
  await client.invalidateQueries({ queryKey: workOrders.billing('shop') });
  expect(await screen.findByText(/Delivery confirmed in QuickBooks/)).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Mark reviewed' })).toBeVisible();
  expect(screen.getAllByRole('radio')).toHaveLength(1);
  expect(rpc).not.toHaveBeenCalled();
});

it.each([
  ['draft', null, true, false], ['held', null, false, false], ['posted', 'voided', true, false], ['posted', 'draft', true, true],
])('respects the original %s slip and access while the invoice is %s', async (status, invoice, allowed, manual) => {
  paperwork.mockReturnValue({ data: allowed });
  query.maybeSingle.mockResolvedValue({ data: {
    ...draft, paperwork_state: status, paperwork_id: 'slip1', invoice_status: invoice,
  } });
  show();
  await screen.findByRole('button', { name: 'Save review' });
  expect(paperwork).toHaveBeenCalledWith('shop', 'actor');
  if (allowed) {
    expect(screen.getByRole('link', { name: 'Open Finished paperwork' })).toHaveAttribute('href', '/dashboard/finished-paperwork?slip=slip1');
  } else {
    expect(screen.getByText(/Ask your shop owner/)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Open Finished paperwork' })).not.toBeInTheDocument();
  }
  expect(screen.queryByRole('radio', { name: 'No customer invoice' })).not.toBeInTheDocument();
  expect(!!screen.queryByRole('radio', { name: 'Invoice sent manually' })).toBe(manual);
});

it('reports a failed read and reloads after a rejected save without claiming success', async () => {
  query.maybeSingle.mockResolvedValueOnce({ error: new Error('unavailable') });
  rpc.mockResolvedValue({ error: new Error('stale') });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry office review' }));
  await screen.findByRole('button', { name: 'Save review' });
  choose('Reviewed · Invoice still needed');
  fireEvent.click(save());
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not confirm the save');
  expect(screen.queryByText('Office review saved.')).not.toBeInTheDocument();
  expect(query.maybeSingle).toHaveBeenCalledTimes(3);
});
