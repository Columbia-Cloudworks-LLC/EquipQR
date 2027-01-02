import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { creationKinds } from '@/features/private-evidence/model';
import { FinanceLink } from './FinanceLink';
import Financing from './Financing';
import { actionsFor, dollars, evidenceSlots, financePath, inGroup, nextReview, type FinanceRecord } from './model';

const office = vi.hoisted(() => ({
  rpc: vi.fn(), currentOrganization: { id: 'yard', userRole: 'owner', userStatus: 'active', isSupportAccess: false },
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: office.rpc } }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => office }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'officer' } }) }));
vi.mock('@/hooks/useFormatTimestamp', () => ({ useFormatTimestamp: () => ({ formatDateTime: (value: string) => value }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const loan: FinanceRecord = {
  id: 'file', equipment: 'machine', name: 'Grader', serial: 'G-20', trade: 'purchase',
  mode: 'ledger', stage: 'open', revision: 2, lender: 'West Bank', reference: 'AGR-191', kind: 'floorplan',
  balance: 740035, due: '2026-06-30', next: '2026-06-10', review: '2026-06-21', until: null, rental: 'permission',
  filing: 'F-100', alerts: ['Rental permission needs verification.'], updated: '2026-06-01',
  terms: { opening: '7400.35', scope: 'blanket', lender: 'West Bank', kind: 'floorplan', debtor: 'Demo LLC' },
  quote: {}, settlement: {}, clearance: {}, proofs: {}, options: [], events: [],
};
const permission = {
  id: 'version', kind: 'rental_consent', document: 'doc', title: 'Consent', version: 2,
  valid: true, pinned: false, starts: null, review: null, expires: '2026-12-31',
};

function show(data: object, query = '?id=file') {
  office.rpc.mockResolvedValueOnce({ data, error: null });
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[financePath + query]}>
    <Financing />
  </MemoryRouter></QueryClientProvider>);
}
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

describe('equipment financing register', () => {
  beforeEach(() => {
    office.rpc.mockReset();
    Object.assign(office.currentOrganization, { userRole: 'owner', userStatus: 'active', isSupportAccess: false });
  });

  it.each([{ userRole: 'member' }, { userStatus: 'inactive' }, { isSupportAccess: true }])('does not fetch private balances for %o', role => {
    Object.assign(office.currentOrganization, role);
    show(loan);
    expect(screen.getByText(/requires active owner/)).toBeVisible();
    expect(office.rpc).not.toHaveBeenCalled();
  });

  it('counts active principal once and lets the office search for a closed filing', async () => {
    office.currentOrganization.userRole = 'admin';
    show([loan, { ...loan, id: 'void', stage: 'void' },
      { ...loan, id: 'old', lender: 'Previous bank', filing: 'Old-2020', stage: 'released', balance: 0 }], '');
    const overview = await screen.findByRole('region', { name: 'Financing overview' });
    expect(within(overview).getByText('$7,400.35')).toBeVisible();
    expect(screen.queryByText('Previous bank')).toBeNull();
    click('All 3');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' old-2020 ' } });
    expect(screen.getByText('Previous bank').closest('a')).toHaveAttribute('href', financePath + '?id=old');
    expect(screen.queryByText('West Bank')).toBeNull();
  });

  it('shows all claims from a machine and scopes the new record picker to the same unit', async () => {
    show([{ ...loan, stage: 'released', balance: 0 }], '?equipment=machine');
    expect(await screen.findByText('West Bank')).toBeVisible();
    office.rpc.mockResolvedValueOnce({ data: [], error: null });
    click('New loan or lien');
    expect(await screen.findByText(/No eligible equipment/)).toBeVisible();
    expect(office.rpc).toHaveBeenLastCalledWith('equipment_financing',
      { p_org: 'yard', p_action: 'units', p_params: { equipment: 'machine', search: '' } });
    expect(screen.queryByText('Create record')).toBeNull();
  });

  it('keeps the date of the next action distinct from the payoff deadline', () => {
    expect(nextReview(loan)).toEqual({ date: '2026-06-10', label: 'Payment' });
    expect(inGroup(loan, 'soon', '2026-05-11')).toBe(true);
    expect(inGroup(loan, 'soon', '2026-05-10')).toBe(false);
    expect(inGroup(loan, 'late', '2026-06-11')).toBe(true);
    expect(inGroup(loan, 'review', '2026-06-01')).toBe(true);
    expect(nextReview({ ...loan, stage: 'quoted', until: '2026-06-04' })?.label).toBe('Quote ends');
    expect(nextReview({ ...loan, stage: 'paid' })?.label).toBe('Filing review');
    expect(nextReview({ ...loan, stage: 'released' })).toBeUndefined();
    expect(dollars(12345678901)).toBe('$123,456,789.01');
  });

  it('offers only the actions supported by the source and stage', () => {
    expect(actionsFor({ ...loan, mode: 'intake' })).toEqual(['terms']);
    expect(actionsFor({ ...loan, mode: 'sale' })).toEqual([]);
    expect(actionsFor({ ...loan, stage: 'void' })).toEqual([]);
    expect(actionsFor({ ...loan, kind: 'lien' })).toEqual(['terms','attach','release']);
    expect(actionsFor({ ...loan, stage: 'quoted' })).toContain('settle');
    expect(actionsFor({ ...loan, stage: 'paid' })).not.toContain('payment');
    expect(actionsFor({ ...loan, stage: 'released' })).toEqual(['replace']);
  });

  it('connects the claim to the purchase, rental list and private evidence', async () => {
    show({ ...loan, proofs: { permission: 'version' }, options: [{ ...permission, pinned: true, valid: false }] });
    expect(await screen.findByText('Review this version')).toBeVisible();
    expect(screen.getByRole('link',{ name: /Purchase & sale/ })).toHaveAttribute('href', '/dashboard/acquisitions?id=purchase');
    expect(screen.getByRole('link',{ name: /Rentals/ })).toHaveAttribute('href', '/dashboard/rentals?equipment=machine');
    expect(screen.getByRole('link',{ name: /Consent · v2/ })).toHaveAttribute('href',
      '/dashboard/private-evidence?subject=finance&subjectId=file&document=doc');
  });

  it('keeps loan-specific evidence on the correct record and requires a reason for replacement', async () => {
    expect(creationKinds('finance').map(([key]) => key)).toContain('payment_confirmation');
    expect(creationKinds('equipment').map(([key]) => key)).not.toContain('payment_confirmation');
    expect(creationKinds('finance').map(([key]) => key)).not.toContain('haul_permit');
    const current = { ...loan, proofs: { permission: 'older' }, options: [permission,
      { ...permission, id: 'unverified', valid: false }, { ...permission, id: 'other', kind: 'finance_agreement' }] };
    expect(evidenceSlots(current, false)).toEqual(['contract','filing']);
    show(current);
    fireEvent.click(await screen.findByRole('button', { name: 'Correct evidence' }));
    const select = screen.getByRole('combobox', { name: 'Lender rental permission' });
    expect(within(select).getAllByRole('option')).toHaveLength(2);
    expect(screen.getByLabelText('Reason for this change')).toBeRequired();
    fireEvent.change(select, { target: { value: 'version' } });
    fireEvent.change(screen.getByLabelText('Reason for this change'), { target: { value: 'Renewal' } });
    fireEvent.click(screen.getByRole('checkbox'));
    office.rpc.mockResolvedValueOnce({ data: { ...current, revision: 3, proofs: { permission: 'version' } }, error: null });
    click('Save entry');
    expect(await screen.findByText(/Consent · v2/)).toBeVisible();
    expect(office.rpc).toHaveBeenLastCalledWith('equipment_financing', { p_org: 'yard', p_action: 'replace',
      p_params: expect.objectContaining({ slot: 'permission', version: 'version', reason: 'Renewal', revision: 2 }) });
  });

  it('previews principal without fees and keeps unsaved amounts when the loan changes elsewhere', async () => {
    show(loan);
    fireEvent.click(await screen.findByRole('button', { name: 'Record payment' }));
    for (const [label, value] of Object.entries({ 'Payment date': '2026-06-01', 'Payment reference': ' CHK-9 ',
      'Principal applied ($)': '100.55', 'Interest and fees ($, optional)': '19.45' })) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    expect(screen.getByText('Remaining principal · $7,299.80')).toBeVisible();
    expect(screen.getByRole('checkbox')).toBeRequired();
    fireEvent.click(screen.getByRole('checkbox'));
    office.rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'Refresh before changing this record.' } });
    click('Save entry');
    expect(await screen.findByRole('alert')).toHaveTextContent('Refresh before changing this record.');
    expect(office.rpc).toHaveBeenLastCalledWith('equipment_financing', { p_org: 'yard', p_action: 'payment',
      p_params: expect.objectContaining({ id: 'file', revision: 2, confirmed: 'yes',
        entry: { day: '2026-06-01', reference: 'CHK-9', principal: '100.55', fees: '19.45' } }) });
    expect(screen.getByLabelText('Principal applied ($)')).toHaveValue('100.55');
  });

  it('links each lender hold to its own record on a sale or rental', () => {
    render(<MemoryRouter><FinanceLink equipment="machine" rows={[loan, { ...loan, id: 'second', kind: 'lien',
      lender: 'Other Bank', stage: 'paid', balance: 0 }]} /></MemoryRouter>);
    expect(screen.getByText('Other Bank · Awaiting release').closest('a')).toHaveAttribute('href', financePath + '?id=second');
    expect(screen.getAllByText(/^Balance /)).toHaveLength(1);
  });
  it('checks a historical settlement against the payment day when adding proof inline', async () => {
    show({ ...loan, stage: 'quoted', quote: { amount: '7400.35', day: '2024-01-01', until: '2024-01-31' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Record payoff' }));
    fireEvent.change(screen.getByLabelText('Payment date'), { target: { value: '2024-01-15' } });
    click('Add document');
    const original = URL.createObjectURL;
    const revoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:payment');
    URL.revokeObjectURL = vi.fn();
    try {
      const file = new File(['test'], 'payment.png', { type: 'image/png' });
      fireEvent.change(screen.getByLabelText('Choose private files'), { target: { files: [file] } });
      fireEvent.load(await screen.findByRole('img', { name: 'Original document' }));
      fireEvent.change(screen.getByLabelText(/What did you check/), { target: { value: 'Lender and payment date' } });
      fireEvent.change(screen.getByLabelText('Expires on'), { target: { value: '2024-01-14' } });
      expect(screen.getByRole('button', { name: 'Verify and use' })).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Expires on'), { target: { value: '2024-01-15' } });
      expect(screen.getByRole('button', { name: 'Verify and use' })).toBeEnabled();
    } finally {
      URL.createObjectURL = original;
      URL.revokeObjectURL = revoke;
    }
  });
});
