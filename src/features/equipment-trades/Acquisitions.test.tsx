import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Acquisitions from './Acquisitions';
import { path, type FileRecord } from './model';

const store = vi.hoisted(() => ({
  org: { id: 'org', userRole: 'owner', userStatus: 'active', isSupportAccess: false },
  rpc: vi.fn(),
}));
vi.mock('@/features/rentals/RentalLink', () => ({ RentalLink: () => null }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrganization: store.org }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user' } }) }));
vi.mock('@/hooks/useFormatTimestamp', () => ({ useFormatTimestamp: () => ({ formatDateTime: (at: string) => at }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: store.rpc } }));
vi.mock('@/features/private-evidence/api', () => ({ choices: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const draft: FileRecord = {
  id: 'file', stage: 'draft', revision: 1, equipment: null, existing: false, name: 'Loader', serial: null,
  seller: 'Vendor', buyer: null, day: null, soldOn: null, updated: '2026-12-20', payoffDue: null,
  totals: { landed: 0, work: 0, invested: 0, due: 0, margin: 0 },
  intake: { name: 'Loader' }, sale: {}, costs: [], proofs: {}, machine: null, scheduled: null, openJobs: 0,
  holds: ['Check the serial plate'], jobs: [], history: [],
  requirements: [{ slot: 'plate', label: 'Plate', side: 'acquisition', kinds: ['serial_plate'],
    options: [{ id: 'version', document: 'doc', caption: 'Intake photo · v1', pinned: false, valid: true }] }],
};
const stock: FileRecord = {
  ...draft, stage: 'stock', equipment: 'unit', holds: [], requirements: [],
  machine: { name: 'Loader', serial: 'AB1234', make: 'Fabrikam', model: 'Q', location: 'Shop',
    owner: 'shop', use: 'resale_inventory', kind: 'off_road' },
};
function show(query = '') {
  render(<MemoryRouter initialEntries={[path + query]}>
    <QueryClientProvider client={new QueryClient()}><Acquisitions /></QueryClientProvider>
  </MemoryRouter>);
}
const reply = (data: object) => store.rpc.mockResolvedValueOnce({ data, error: null });
const button = (name: string) => screen.getByRole('button', { name });

describe('acquisition and resale desk', () => {
  beforeEach(() => {
    store.rpc.mockReset();
    store.org.isSupportAccess = false;
    store.org.userRole = 'owner';
  });

  it.each(['member', 'support'])('denies a %s view without fetching private values', role => {
    if (role === 'support') store.org.isSupportAccess = true;
    else store.org.userRole = role;
    show('?id=file');
    expect(screen.getByText(/require active owner/)).toBeInTheDocument();
    expect(store.rpc).not.toHaveBeenCalled();
  });

  it('groups live inventory separately from completed transfers', async () => {
    reply([stock, { ...draft, id: 'sold', stage: 'sold', name: 'Dozer', buyer: 'Quarry' }]);
    show();
    expect(await screen.findByText('Loader')).toBeInTheDocument();
    expect(screen.queryByText('Dozer')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Sold/ }));
    expect(screen.getByText('Dozer')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'other buyer' } });
    expect(screen.getByText('No matching records')).toBeInTheDocument();
  });

  it('creates a named draft before delivery and requires saved version selections', async () => {
    show('?new=1');
    fireEvent.change(screen.getByLabelText('Equipment name'), { target: { value: 'Loader' } });
    reply(draft);
    reply(draft);
    fireEvent.click(button('Save purchase draft'));
    expect(await screen.findByText('Check the serial plate')).toBeInTheDocument();
    expect(store.rpc).toHaveBeenCalledWith('equipment_trade', expect.objectContaining({
      p_org: 'org', p_action: 'create', p_params: expect.objectContaining({ intake: { name: 'Loader' } }),
    }));
    expect(button('Receive into stock')).toBeDisabled();
    expect(screen.getByText(/Open private documents/).getAttribute('href')).toContain('subject=acquisition');
    fireEvent.change(screen.getByLabelText('Plate'), { target: { value: 'version' } });
    expect(screen.getByText(/Save before opening documents/)).toBeInTheDocument();
    reply({ ...draft, revision: 2, holds: [], proofs: { plate: 'version' } });
    fireEvent.click(button('Save changes'));
    await waitFor(() => expect(button('Receive into stock')).toBeEnabled());
    expect(screen.getByText(/Review original and versions/).getAttribute('href')).toContain('&document=doc');
    expect(store.rpc).toHaveBeenCalledWith('equipment_trade', expect.objectContaining({
      p_action: 'save', p_params: expect.objectContaining({ id: 'file', revision: 1, proofs: { plate: 'version' } }),
    }));
  });

  it('does not offer a rental-only unit for sale', async () => {
    reply({ ...stock, machine: { ...stock.machine, use: 'rental_fleet' } });
    show('?equipment=unit');
    expect(await screen.findByText(/Review the intended use/)).toBeInTheDocument();
    expect(button('Start sale')).toBeDisabled();
  });

  it('saves selling details without submitting the server classification', async () => {
    const selling = { ...stock, stage: 'selling', sale: { use: 'resale_inventory', checked: 'yes' } };
    reply(selling);
    show('?id=file');
    fireEvent.change(await screen.findByLabelText('Selling price ($)'), { target: { value: '800' } });
    expect(screen.getByLabelText(/I confirmed payment/)).not.toBeChecked();
    reply({ ...selling, revision: 2, sale: { ...selling.sale, price: '800', checked: 'no' } });
    fireEvent.click(button('Save changes'));
    await waitFor(() => expect(button('Save changes')).toBeDisabled());
    expect(store.rpc).toHaveBeenLastCalledWith('equipment_trade', expect.objectContaining({
      p_action: 'save', p_params: expect.objectContaining({ sale: { price: '800', checked: 'no' } }),
    }));
  });

  it('requires explicit confirmation, preserves the revision and surfaces a stale sale', async () => {
    reply({ ...stock, stage: 'selling', sale: { use: 'resale_inventory', price: '400' } });
    show('?id=file');
    fireEvent.click(await screen.findByRole('button', { name: 'Complete sale' }));
    expect(store.rpc).toHaveBeenCalledTimes(1);
    store.rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'Reload the current file' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Complete sale' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Reload the current file');
    expect(store.rpc).toHaveBeenLastCalledWith('equipment_trade', {
      p_action: 'close', p_org: 'org', p_params: expect.objectContaining({ id: 'file', revision: 1, confirmed: 'yes' }),
    });
  });

  it('locks a scheduled transfer while keeping the handoff link available', async () => {
    reply({ ...stock, stage: 'sold', scheduled: '2099-01-01T00:00:00Z' });
    show('?id=file');
    expect(await screen.findByText('Release scheduled.')).toBeInTheDocument();
    expect(screen.getByLabelText('Selling price ($)')).toBeDisabled();
    expect(screen.getByText(/View equipment and Service Passport/)).toHaveAttribute('href', '/dashboard/equipment/unit');
    expect(screen.queryByText('Correct linked evidence')).toBeNull();
  });
});
