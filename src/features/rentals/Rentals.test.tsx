import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Rentals from './Rentals';
import { RentalLink } from './RentalLink';
import { allowed, matches, path, update, type Rental } from './model';

const store = vi.hoisted(() => ({
  org: { id: 'org', userRole: 'owner', userStatus: 'active', isSupportAccess: false },
  rpc: vi.fn(),
}));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrganization: store.org }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user' } }) }));
vi.mock('@/hooks/useFormatTimestamp', () => ({ useFormatTimestamp: () => ({ formatDateTime: (at: string) => at }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: store.rpc } }));
vi.mock('@/features/private-evidence/api', () => ({ choices: vi.fn().mockResolvedValue([]) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const draft: Rental = {
  id: 'file', equipment: 'unit', stage: 'draft', revision: 1, renter: 'Quarry', reference: 'Q456', due: '2026-12-25',
  out: null, off: null, pickup: null, returned: null, closed: null, job: null, confirmation: null, rent: null, updated: '2026-12-22',
  machine: { name: 'Loader', serial: 'AB1234', kind: 'off_road', use: 'rental_and_resale', trade: 'deal', financed: true },
  terms: { renter: 'Quarry' }, outbound: {}, inbound: {}, proofs: {}, settlement: {}, holds: ['Check lender consent'],
  warnings: [], jobStatus: null, currentHours: 25, requirements: [], history: [],
  delta: { hours: null, over: null, fuel: null, missing: [], unexpected: [] },
};
const onRent: Rental = { ...draft, stage: 'out', out: '2026-12-23', holds: [], warnings: ['Review coverage'] };

function show(query = '?id=file', link = false) {
  render(<MemoryRouter initialEntries={[path + query]}>
    <QueryClientProvider client={new QueryClient()}>
      {link ? <RentalLink org="org" equipment="unit" /> : <Rentals />}
    </QueryClientProvider>
  </MemoryRouter>);
}
const reply = (data: object) => store.rpc.mockResolvedValueOnce({ data, error: null });
const button = (name: string) => screen.getByRole('button', { name });

describe('rentals and returns', () => {
  beforeEach(() => {
    store.rpc.mockReset();
    store.org.isSupportAccess = false;
    store.org.userRole = 'owner';
  });

  it.each(['member', 'support'])('does not open a private rental for %s', role => {
    if (role === 'support') store.org.isSupportAccess = true;
    else store.org.userRole = role;
    show();
    expect(screen.getByText(/require active owner/)).toBeInTheDocument();
    expect(store.rpc).not.toHaveBeenCalled();
  });

  it('leaves call-off and yard receipt available when the truck is booked', () => {
    const trips = [{ id: 'run', leg: 'pickup', stage: 'planned', ticket: null, cost: null, charge: null, review: false }] as const;
    expect(allowed({ ...onRent, trips: [...trips] })).toEqual(['call', 'return']);
    expect(allowed({ ...onRent, stage: 'called', trips: [...trips] })).toEqual(['return']);
  });

  it('renders only a custody notice from the crew status response', async () => {
    reply({ stage: 'called' });
    show('', true);
    expect(await screen.findByText(/Awaiting pickup · Hold for rental/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    expect(store.rpc).toHaveBeenCalledExactlyOnceWith('equipment_rental',
      { p_action: 'status', p_org: 'org', p_params: { equipment: 'unit' } });
  });

  it('links staff to the current rental on an equipment record', async () => {
    reply({ stage: 'returned', id: 'file', count: 1 });
    show('', true);
    expect(await screen.findByRole('link')).toHaveAttribute('href', path + '?id=file');
  });

  it('keeps reservations, overdue rentals and closed rent distinct', async () => {
    reply([draft, { ...onRent, id: 'out', renter: 'Barn' }, { ...draft, id: 'done', renter: 'Field', stage: 'closed', rent: '625.75' }]);
    show('');
    expect(await screen.findByText('Quarry')).toBeInTheDocument();
    expect(screen.queryByText('Field')).toBeNull();
    expect(screen.getByText('$625.75')).toBeInTheDocument();
    fireEvent.click(button('Closed 1'));
    expect(screen.getByText('Field')).toBeInTheDocument();
    expect(matches(onRent, 'overdue', '2026-12-25')).toBe(false);
    expect(matches(onRent, 'overdue', '2026-12-26')).toBe(true);
    expect(matches({ ...onRent, stage: 'called' }, 'overdue', '2026-12-26')).toBe(false);
  });

  it('saves a revision before allowing dispatch and links the source file', async () => {
    reply(draft);
    show();
    expect(await screen.findByText('Check lender consent')).toBeInTheDocument();
    expect(button('Dispatch equipment')).toBeDisabled();
    expect(screen.getByText('Acquisition & resale')).toHaveAttribute('href', '/dashboard/acquisitions?id=deal');
    expect(screen.getByText(/Open private documents/)).toHaveAttribute('href', '/dashboard/private-evidence?subject=rental&subjectId=file');
    fireEvent.change(screen.getByLabelText('Legal renter'), { target: { value: 'Quarry LLC' } });
    expect(button('Dispatch equipment')).toBeDisabled();
    reply({ ...draft, revision: 2, terms: { renter: 'Quarry LLC' }, holds: [] });
    fireEvent.click(button('Save changes'));
    await waitFor(() => expect(button('Dispatch equipment')).toBeEnabled());
    expect(store.rpc).toHaveBeenLastCalledWith('equipment_rental', expect.objectContaining({
      p_action: 'save', p_params: expect.objectContaining({ id: 'file', revision: 1, terms: { renter: 'Quarry LLC' } }),
    }));
  });

  it('accepts a physical return despite a warning and requires a custody note', async () => {
    reply(onRent);
    show();
    expect(await screen.findByText('Review coverage')).toBeInTheDocument();
    fireEvent.click(button('Receive at yard'));
    const dialog = within(screen.getByRole('dialog'));
    const submit = dialog.getByRole('button', { name: 'Receive at yard' });
    expect(submit).toBeDisabled();
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Driver returned keys' } });
    reply({ ...onRent, stage: 'returned', returned: '2026-12-25', revision: 2, holds: ['Inspect before release'],
      delta: { hours: 10, over: 2, fuel: 45, missing: ['BR-01'], unexpected: ['BR-02'] } });
    fireEvent.click(submit);
    expect(await screen.findByText('Missing · BR-01')).toBeInTheDocument();
    expect(screen.getByText('Unexpected · BR-02')).toBeInTheDocument();
    expect(button('Complete return')).toBeDisabled();
    expect(store.rpc).toHaveBeenLastCalledWith('equipment_rental', expect.objectContaining({
      p_action: 'return', p_params: expect.objectContaining({ revision: 1, note: 'Driver returned keys' }),
    }));
  });

  it('offers one repair only after saving the damage finding', () => {
    const file: Rental = { ...onRent, stage: 'returned', inbound: { damage: 'yes' } };
    expect(allowed(file)).toEqual(['repair', 'dispute', 'close']);
    expect(allowed({ ...file, job: 'job' })).toEqual(['dispute', 'close']);
    expect(allowed({ ...file, depositHold:true, rerentalHold:true })).toEqual(['repair','clear_deposit','clear_rerental','close']);
    expect(allowed({ ...file, stage: 'closed' })).toEqual([]);
  });

  it('clears dependent proof and readings when selections change', () => {
    const file = { ...draft, terms: { checked: 'yes', coverage: 'policy' }, outbound: { meter: 'working', hours: '123' },
      proofs: { agreement: 'a', protection: 'b', liability: 'c' } };
    expect(update(file, 'terms', 'customer', 'new').proofs).toEqual({ agreement: 'a' });
    const waiver = update(file, 'terms', 'coverage', 'waiver');
    expect(waiver.proofs).toEqual({ agreement: 'a', liability: 'c' });
    expect(waiver.terms.checked).toBeUndefined();
    expect(update(file, 'outbound', 'meter', 'broken').outbound).toEqual({ meter: 'broken' });
    expect(file.outbound.hours).toBe('123');
  });
});
