import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { workOrders } from '@/lib/queryKeys';
import { isDashboardQuery } from '@/lib/queryKeys/dashboard';
import { PaymentFollowUp } from './PaymentFollowUp';
import { WorkPaymentQueue } from './WorkPaymentQueue';

const { state, query, from, rpc } = vi.hoisted(() => {
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn(),
    range: vi.fn(), details: vi.fn(),
  };
  query.order.mockImplementation((field: string) => field === 'delivery_number' ? query.details() : query);
  return {
    state: { userRole: 'owner', userStatus: 'active', isSupportAccess: false, online: true, user: 'actor', org: 'shop' },
    query, from: vi.fn(() => query), rpc: vi.fn(),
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
vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({
    timeZone: 'America/Chicago', formatDate: (value: string) => value.slice(0, 10), formatDateTime: (value: string) => value,
  }),
}));

const source = {
  organization_id: 'shop', id: 'job', title: 'Service loader', equipment_name: 'Loader 8', has_pm: true,
  needs_attention: true, needs_check: true, verify_first: true, check_count: 3, overdue_count: 2, verify_count: 1,
  payment_key: 'rev1', follow_up_id: 'opaque1', can_settle: true, delivery_number: 1, delivery_count: 1,
};
const manual = { ...source, manual_delivery: true, delivery_reference: 'Private INV-001' };
const linked = {
  ...source, payment_key: 'rev2', follow_up_id: 'opaque2', can_settle: false, verify_first: false,
  invoice_status: 'partially_paid', quickbooks_invoice_id: '775', quickbooks_invoice_environment: 'sandbox',
  overdue: true, invoice_due_date: '2026-01-10', invoice_balance_cents: 1950, invoice_last_checked_at: '2026-01-11T13:00:00Z',
};
const scheduled = {
  ...manual, payment_key: 'rev3', next_check_at: '2099-07-01T20:30:00.000Z', needs_check: false,
  check_note: 'Check the deposit first', check_recorded_at: '2027-01-01T10:00:00Z', check_by_name: 'Alex',
};
const settled = {
  ...manual, payment_key: 'rev4', needs_check: false, needs_attention: false, can_settle: false,
  settlement_reference: 'RCPT-1', settled_at: '2027-01-01T20:00:00Z', settled_by_name: 'Sam',
};
const page = { data: [source], count: 6 };
const detail = <PaymentFollowUp org="shop" job="job" open />;
const role = { name: 'Payment follow-up' };
const button = (name: string) => screen.getByRole('button', { name });
const write = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const details = (...rows: object[]) => query.details.mockResolvedValue({ data: rows, count: rows.length });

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
  query.range.mockResolvedValue(page);
  details(manual);
  rpc.mockResolvedValue({ data: true });
});

it.each([
  { userRole: 'member' }, { userRole: 'technician' }, { userRole: 'manager' }, { userRole: 'requestor' },
  { userStatus: 'inactive' }, { isSupportAccess: true }, { user: 'old-actor' }, { org: 'different' },
])('does not fetch private information for an unauthorized session %o', access => {
  Object.assign(state, access);
  show(<><WorkPaymentQueue />{detail}</>);
  expect(from).not.toHaveBeenCalled();
  expect(screen.queryByRole('region')).not.toBeInTheDocument();
});

it('prevents cross-shop reads and suppresses actions offline', () => {
  show(<PaymentFollowUp org="other" job="job" open />);
  state.online = false;
  show(<><WorkPaymentQueue />{detail}</>);
  expect(from).not.toHaveBeenCalled();
  expect(screen.getByText('Reconnect to check payment.')).toBeVisible();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('counts every team and distinguishes two invoices on one job while keeping the filtered calendar intact', async () => {
  state.userRole = 'admin';
  query.range.mockResolvedValue({ ...page, data: [{ ...source, delivery_count: 2 }, { ...linked, delivery_number: 2, delivery_count: 2 }] });
  const filters = '?view=calendar&status=active&team=crew&billing=2';
  const client = show(<WorkPaymentQueue />, '/dashboard/work-orders' + filters);
  const notice = await screen.findByRole('region', role);
  expect(notice).toHaveTextContent('3 of 6 invoices need a check now');
  expect(notice).toHaveTextContent('2 overdue · 1 to verify first');
  expect(notice).toHaveTextContent('All teams, including equipment without a team.');
  expect(query.eq.mock.calls).toEqual([['organization_id', 'shop'], ['needs_attention', true]]);
  expect(query.order.mock.calls).toEqual(['sort_at', 'id', 'follow_up_id'].map(field => [field, { ascending: true }]));
  expect(query.range).toHaveBeenCalledWith(0, 4);
  expect(query.select).toHaveBeenCalledWith(expect.not.stringMatching(/note|reference|name, check|balance|payment_key/), { count: 'exact' });
  const key = [...workOrders.billing('shop'), 'queue', 'actor', 'payments', 1];
  expect(client.getQueryData(key)).toBeDefined();
  expect(isDashboardQuery(key, 'shop')).toBe(true);
  expect(isDashboardQuery(key, 'other')).toBe(false);
  fireEvent.click(button('Review payments'));
  for (const n of [1, 2]) {
    expect(screen.getByRole('link', { name: 'Service loader · Invoice ' + n + ' of 2' }))
      .toHaveAttribute('href', '/dashboard/work-orders/job?payments=review&delivery=opaque' + n);
  }
  expect(screen.getByText('Partially paid')).toBeVisible();
  expect(screen.getByText('No invoice due date')).toBeVisible();
  expect(screen.getByText('Invoice due 2026-01-10 (UTC)')).toBeVisible();
  expect(screen.getByText('Verify first')).toBeVisible();
  expect(notice).not.toHaveTextContent('19.50');
  query.range.mockResolvedValue({ ...page, data: [{ ...scheduled, check_count: 0 }] });
  fireEvent.click(button('Next payment page'));
  expect(await screen.findByText('Check scheduled')).toBeVisible();
  expect(screen.getByText('Page 2 of 2')).toBeVisible();
  expect(notice).toHaveTextContent('6 invoices · All checks scheduled');
  expect(query.range).toHaveBeenCalledWith(5, 9);
  expect(screen.getByTestId('query')).toHaveTextContent(filters + '&payments=2');
  fireEvent.click(button('Hide payments'));
  expect(screen.getByTestId('query').textContent).toBe(filters);
});

it('recovers disappearing pages and refuses a false all-clear on missing counts', async () => {
  query.range.mockResolvedValueOnce({ error: { code: 'PGRST103' } })
    .mockResolvedValueOnce({ data: [{ ...source, verify_count: undefined }], count: 6 });
  show(<WorkPaymentQueue />, '/dashboard?payments=9');
  fireEvent.click(await screen.findByRole('button', { name: 'Retry payments' }));
  expect(await screen.findByText('Page 1 of 2')).toBeVisible();
  expect(screen.getByTestId('query')).toHaveTextContent('?payments=1');
});

it('shows the invoice due date independently of the scheduled check, including a private note and its author', async () => {
  details({ ...scheduled, invoice_due_date: '2099-06-01' });
  show();
  expect(await screen.findByText('Invoice due 2099-06-01 (UTC)')).toBeVisible();
  expect(screen.getByText('Private note · Check the deposit first')).toBeVisible();
  expect(screen.getByText(/Set by Alex · 2027-01-01/)).toBeVisible();
  fireEvent.click(button('Change next check'));
  expect(screen.getByLabelText(/Next check \(America\/Chicago\)/)).toHaveValue('2099-07-01T15:30');
  details(manual);
  fireEvent.click(button('Remove check'));
  expect(await screen.findByText('Check now')).toBeVisible();
  expect(rpc).toHaveBeenCalledWith('record_work_order_payment_follow_up', expect.objectContaining({
    p_action: 'clear_check', p_payment_key: 'rev3', p_note: undefined, p_next_check_at: undefined,
  }));
  expect(screen.queryByText(/Check the deposit first/)).not.toBeInTheDocument();
});

it('schedules only a future zoned time with a private note, invalidating open payment queues', async () => {
  show(<><WorkPaymentQueue />{detail}</>);
  fireEvent.click(await screen.findByRole('button', { name: 'Set next check' }));
  expect(screen.getByRole('textbox', { name: 'Private note' })).toHaveAttribute('maxlength', '300');
  write(/Next check \(/, '2020-01-01T12:00');
  expect(button('Save check')).toBeDisabled();
  write(/Next check \(/, '2099-07-01T15:30');
  write('Private note', '  ');
  expect(button('Save check')).toBeDisabled();
  write('Private note', ' Check the deposit first ');
  details(scheduled);
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(button('Save check'));
  expect(await screen.findByText('Next check saved.')).toBeVisible();
  expect(rpc).toHaveBeenCalledWith('record_work_order_payment_follow_up', {
    p_action: 'schedule', p_organization_id: 'shop', p_work_order_id: 'job',
    p_payment_key: 'rev1', p_note: scheduled.check_note, p_next_check_at: scheduled.next_check_at,
  });
  expect(query.range).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Private note · Check the deposit first')).toBeVisible();
});

it('confirms verified manual payment with a reference and permits correction without updating accounting', async () => {
  const client = show();
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm payment' }));
  const key = [...workOrders.billing('shop'), 'job', 'actor', 'job', 'payments'];
  expect(client.getQueryData(key)).toBeDefined();
  expect(isDashboardQuery(key, 'shop')).toBe(false);
  expect(query.eq.mock.calls).toEqual([['organization_id', 'shop'], ['id', 'job']]);
  expect(screen.getByText(/partial payment still needs/)).toBeVisible();
  write('Payment reference', '   ');
  expect(button('Save payment confirmation')).toBeDisabled();
  write('Payment reference', ' RCPT-1  ');
  expect(rpc).not.toHaveBeenCalled();
  details(settled);
  fireEvent.click(button('Save payment confirmation'));
  expect(await screen.findByText('Payment confirmation saved.')).toBeVisible();
  expect(screen.getByText(/Confirmed by Sam/)).toBeVisible();
  expect(screen.getByText('Payment reference · RCPT-1')).toBeVisible();
  expect(rpc).toHaveBeenCalledWith('record_work_order_payment_follow_up', expect.objectContaining({
    p_action: 'settle', p_note: 'RCPT-1', p_payment_key: 'rev1',
  }));
  fireEvent.click(button('Correct payment'));
  details(manual);
  fireEvent.click(button('Reopen payment follow-up'));
  expect(await screen.findByText('Check now')).toBeVisible();
  expect(rpc).toHaveBeenLastCalledWith('record_work_order_payment_follow_up', expect.objectContaining({
    p_action: 'undo_settlement', p_note: undefined, p_payment_key: 'rev4',
  }));
});

it('shows a saved partial balance only alongside its last check and hides untrusted or missing amounts', async () => {
  details(linked);
  const client = show();
  expect(await screen.findByText('Saved balance $19.50')).toBeVisible();
  expect(screen.getByText('Partially paid')).toBeVisible();
  expect(screen.getByText('Overdue')).toBeVisible();
  expect(screen.getByText(/Last invoice check · 2026-01-11/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Verify in QuickBooks' })).toHaveAttribute('href', expect.stringContaining('775'));
  expect(screen.queryByRole('button', { name: 'Confirm payment' })).not.toBeInTheDocument();
  details({ ...linked, verify_first: true, invoice_sync_failed: true, invoice_balance_cents: null });
  await client.invalidateQueries({ queryKey: workOrders.billing('shop') });
  expect(await screen.findByText(/QuickBooks sync failed/)).toBeVisible();
  expect(screen.queryByText(/Saved balance/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Confirm payment' })).not.toBeInTheDocument();
  details({ ...linked, verify_first: true, invoice_status: 'paid' });
  await client.invalidateQueries({ queryKey: workOrders.billing('shop') });
  expect(await screen.findByText(/may be old or incomplete/)).toBeVisible();
  expect(screen.queryByText(/Saved balance/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Payment confirmed/)).not.toBeInTheDocument();
});

it('keeps provider proof separate from an earlier confirmation that can be removed', async () => {
  details({ ...settled, payment_confirmed: true });
  show();
  expect(await screen.findByText('Payment confirmed in QuickBooks')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Set next check' })).not.toBeInTheDocument();
  fireEvent.click(button('Correct payment'));
  expect(screen.getByText(/QuickBooks still confirms payment/)).toBeVisible();
  expect(button('Remove manual verification')).toBeEnabled();
  expect(rpc).not.toHaveBeenCalled();
});

it('keeps the selected earlier invoice distinct and makes an erroneous delivery reversible without claiming payment', async () => {
  const first = { ...manual, delivery_count: 2, can_retract: true };
  const second = { ...linked, delivery_count: 2, delivery_number: 2 };
  const corrected = {
    ...first, needs_attention: false, can_settle: false, can_retract: false, payment_key: 'rev5',
    retracted_at: '2027-01-01T20:00:00Z', retracted_by_name: 'Sam', retraction_reason: 'Duplicate entry',
  };
  details(second, first);
  show(<PaymentFollowUp org="shop" job="job" open delivery="opaque1" />);
  const older = await screen.findByRole('article', { name: 'Invoice 1 of 2' });
  const newer = screen.getByRole('article', { name: 'Invoice 2 of 2' });
  expect(screen.getAllByRole('article')[0]).toBe(older);
  expect(older).toHaveTextContent('Invoice 1 of 2 · Selected');
  expect(older).toHaveTextContent('Private INV-001');
  expect(newer).not.toHaveTextContent('Private INV-001');
  expect(within(newer).queryByRole('button', { name: 'Correct earlier delivery' })).not.toBeInTheDocument();
  fireEvent.click(within(older).getByRole('button', { name: 'Correct earlier delivery' }));
  expect(button('Retract delivery record')).toBeDisabled();
  write('Correction reason', 'Duplicate entry');
  details(second, corrected);
  fireEvent.click(button('Retract delivery record'));
  expect(await within(older).findByText('Delivery record retracted.')).toBeVisible();
  expect(older).toHaveTextContent('Correction reason · Duplicate entry');
  expect(older).toHaveTextContent('Retracted by Sam');
  expect(older).not.toHaveTextContent('Payment confirmed');
  expect(newer).not.toHaveTextContent('Delivery record retracted');
  expect(rpc).toHaveBeenCalledWith('record_work_order_payment_follow_up', expect.objectContaining({
    p_action: 'retract_delivery', p_note: 'Duplicate entry', p_payment_key: first.payment_key,
  }));
  fireEvent.click(button('Restore delivery'));
  details(second, first);
  fireEvent.click(button('Restore delivery record'));
  expect(await within(older).findByText('Check now')).toBeVisible();
  expect(rpc).toHaveBeenLastCalledWith('record_work_order_payment_follow_up', expect.objectContaining({
    p_action: 'restore_delivery', p_note: undefined, p_payment_key: corrected.payment_key,
  }));
});

it('warns when the invoice deep link no longer matches and never reuses a stale editor for a changed delivery', async () => {
  const client = show(<PaymentFollowUp org="shop" job="job" open delivery="missing" />);
  expect(await screen.findByRole('alert')).toHaveTextContent('The selected invoice is unavailable.');
  fireEvent.click(button('Confirm payment'));
  write('Payment reference', 'DRAFT');
  details({ ...manual, payment_key: 'new-version' });
  await client.invalidateQueries({ queryKey: workOrders.billing('shop') });
  expect(await screen.findByText(/This invoice changed/)).toBeVisible();
  expect(button('Save payment confirmation')).toBeDisabled();
  expect(rpc).not.toHaveBeenCalled();
});

it('avoids false success after a failed read and a rejected save, preserving the available draft for retry', async () => {
  query.details.mockResolvedValueOnce({ error: new Error('failed') });
  rpc.mockResolvedValueOnce({ error: new Error('stale') });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Retry payment follow-up' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm payment' }));
  write('Payment reference', 'RCPT-1');
  fireEvent.click(button('Save payment confirmation'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not confirm this change');
  expect(screen.getByLabelText('Payment reference')).toHaveValue('RCPT-1');
  expect(screen.queryByText('Payment confirmation saved.')).not.toBeInTheDocument();
  expect(query.details).toHaveBeenCalledTimes(3);
  details(settled);
  fireEvent.click(button('Save payment confirmation'));
  expect(await screen.findByText('Payment confirmation saved.')).toBeVisible();
});

it('hides a confirmed empty payment queue after the last invoice settles on another screen', async () => {
  const client = show(<WorkPaymentQueue onDashboard />);
  expect(await screen.findByRole('region', role)).toBeVisible();
  query.range.mockResolvedValue({ count: 0, data: [] });
  await client.invalidateQueries({ queryKey: workOrders.billing('shop') });
  await waitFor(() => expect(screen.queryByRole('region', role)).not.toBeInTheDocument());
});
