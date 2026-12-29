import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Transport from './Transport';
import { TransportLink } from './TransportLink';
import { driverCopy } from './driverSheet';
import { compareKit, sourceUrl, transportPath, tripChange, tripMatches, type Trip } from './model';

const backend = vi.hoisted(() => ({
  rpc: vi.fn(), shop: { id: 'HQ', userRole: 'admin', userStatus: 'active', isSupportAccess: false },
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: backend.rpc } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'dispatcher' } }) }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrganization: backend.shop }) }));
vi.mock('@/hooks/useFormatTimestamp', () => ({ useFormatTimestamp: () => ({ formatDateTime: (date: string) => date }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const booking: Trip = {
  id: 'run', source: 'reservation', sourceRevision: 12, equipment: 'loader', revision: 4, leg: 'delivery', stage: 'planned',
  manifest: { name: 'Wheel loader', serial: 'SN800', kind: 'off_road', party: 'Private renter', kit: 'Bucket, C1', site: 'South gate' },
  plan: { checked: 'yes', method: 'carrier', reference: 'BOL-77', estimate: '235.99', driver: 'Pat', carrier: 'Test Hauler',
    authority: 'MC1', gate: 'yes', permit: 'required', route: 'Gate 3', origin: 'Shop', destination: 'South gate' },
  receipt: {}, proofs: { gate_pass: 'doc1', haul_permit: 'doc2', carrier_cover: 'doc3' }, requirements: [],
  origin: 'Shop', destination: 'South gate', start: '2026-06-02T12:00:00Z', due: '2026-06-02T17:00:00Z', method: 'carrier',
  departed: null, arrived: null, closed: null, exception: false, driver: 'Pat', ticket: 'BOL-77', updated: '2026-06-02',
  billing: 'shop', cost: null, charge: null, warnings: [], holds: [], events: [],
};

function visit(data: object, path = '?id=run') {
  backend.rpc.mockResolvedValueOnce({ data, error: null });
  render(<MemoryRouter initialEntries={[transportPath + path]}><QueryClientProvider client={new QueryClient()}>
    <Transport />
  </QueryClientProvider></MemoryRouter>);
}

describe('transport board and custody', () => {
  beforeEach(() => {
    backend.rpc.mockReset();
    Object.assign(backend.shop, { userRole: 'admin', userStatus: 'active', isSupportAccess: false });
  });

  it.each([{ userRole: 'member' }, { userStatus: 'inactive' }, { isSupportAccess: true }])('keeps the board private for %o', access => {
    Object.assign(backend.shop, access);
    visit(booking);
    expect(screen.getByText(/requires active owner/)).toBeVisible();
    expect(backend.rpc).not.toHaveBeenCalled();
  });

  it('gives crew a stage without a private link', () => {
    render(<TransportLink scope="equipment" id="loader" office={false} stage="moving" />);
    expect(screen.getByText(/Transport · In transit/)).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('links office staff to reviewed costs and flags changed proof', () => {
    render(<MemoryRouter><TransportLink scope="rental" id="reservation" trips={[{ id: 'run', leg: 'pickup', stage: 'closed',
      ticket: 'QA Ticket', cost: '32.55', charge: '45', review: true }]} /></MemoryRouter>);
    expect(screen.getByText('Customer charge $45.00').closest('a')).toHaveAttribute('href', transportPath + '?id=run');
    expect(screen.getByText('Freight $32.55')).toBeVisible();
    expect(screen.getByText('Review trip evidence')).toBeVisible();
  });

  it('filters by equipment and includes closed trips when opened from a machine', async () => {
    visit([{ ...booking, stage: 'closed' }], '?equipment=loader');
    expect(await screen.findByText('Wheel loader')).toBeVisible();
    expect(backend.rpc).toHaveBeenCalledWith('equipment_transport',
      { p_org: 'HQ', p_action: 'list', p_params: { equipment: 'loader' } });
    fireEvent.change(screen.getByLabelText('Search trips'), { target: { value: 'other' } });
    expect(screen.queryByText('Wheel loader')).toBeNull();
  });

  it('links to the rental and scoped evidence and prevents release on missing proof', async () => {
    visit({ ...booking, holds: ['Evidence · haul_permit'] });
    expect(await screen.findByText(/Verify and select · Transport permit/)).toBeVisible();
    expect(screen.getByText('Release load')).toBeDisabled();
    expect(screen.getByText(/Open rental/)).toHaveAttribute('href', '/dashboard/rentals?id=reservation');
    expect(screen.getByText(/Open private documents/)).toHaveAttribute('href',
      '/dashboard/private-evidence?subject=transport&subjectId=run');
  });

  it('requires a fresh signoff and save after a route change', async () => {
    visit(booking);
    const button = await screen.findByText('Release load');
    expect(button).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Delivery city'), { target: { value: 'Waco' } });
    expect(button).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByText('Save changes')).toBeEnabled();
  });

  it('confirms dispatch against both revisions and keeps a stale trip open', async () => {
    visit(booking);
    backend.rpc.mockResolvedValueOnce({ error: { code: 'P0001', message: 'Refresh to review source changes.' } });
    fireEvent.click(await screen.findByText('Release load'));
    const confirm = within(screen.getByRole('dialog'));
    expect(confirm.getByText(/also dispatches the rental/)).toBeVisible();
    const release = confirm.getByText('Release load');
    expect(release).toBeDisabled();
    fireEvent.change(confirm.getByRole('textbox'), { target: { value: 'Pat at shop' } });
    fireEvent.click(release);
    expect(await confirm.findByText('Refresh to review source changes.')).toBeVisible();
    expect(backend.rpc).toHaveBeenLastCalledWith('equipment_transport', { p_org: 'HQ', p_action: 'depart',
      p_params: { id: 'run', revision: 4, sourceRevision: 12, note: 'Pat at shop', confirmed: 'yes' } });
  });

  it('allows an actual yard arrival after a document warning', async () => {
    visit({ ...booking, leg: 'pickup', stage: 'moving', departed: booking.start, warnings: ['carrier_cover'] });
    fireEvent.click(await screen.findByText('Record arrival'));
    expect(screen.getByText(/billing cutoff stays unchanged/)).toBeVisible();
    expect(screen.queryByText('Cancel trip')).toBeNull();
  });

  it('distinguishes late pickups, overdue deliveries and open exceptions', () => {
    const noon = Date.parse('2026-06-02T13:00:00Z');
    expect(tripMatches(booking, 'late', noon)).toBe(true);
    expect(tripMatches({ ...booking, stage: 'moving' }, 'late', noon)).toBe(false);
    expect(tripMatches({ ...booking, stage: 'arrived', exception: true }, 'issues', noon)).toBe(true);
    expect(tripMatches({ ...booking, stage: 'closed', exception: true }, 'issues', noon)).toBe(false);
    expect(sourceUrl('purchase', 'x')).toBe('/dashboard/acquisitions?id=x');
    expect(sourceUrl('sale', 'x')).toBe('/dashboard/acquisitions?id=x');
  });

  it('drops obsolete selections when switching haulers and changing site requirements', () => {
    const change = tripChange(booking, 'plan', 'method', 'shop');
    expect(change.plan.carrier).toBeUndefined();
    expect(change.plan.authority).toBeUndefined();
    expect(change.proofs.carrier_cover).toBeUndefined();
    const site = tripChange(tripChange(change, 'plan', 'gate', 'no'), 'plan', 'permit', 'private');
    expect(site.proofs).toEqual({});
    expect(booking.proofs).toHaveProperty('haul_permit');
  });

  it('compares attachment IDs across cases and ordering', () => {
    expect(compareKit('A, B, Tray', 'b, tray, C')).toEqual({ missing: ['A'], extra: ['C'] });
  });

  it('limits the driver copy to operational details', () => {
    const text = JSON.stringify(driverCopy({ ...booking, receipt: { invoice: 'INV-Z' },
      events: [{ at: 'today', revision: 1, action: 'report', note: 'Office only', actor: 'Owner' }] }, () => 'today'));
    expect(text).toContain('SN800');
    expect(text).toContain('Gate 3');
    expect(text).not.toMatch(/Private renter|235\.99|INV-Z|doc1|Office only|reservation/);
  });
});
