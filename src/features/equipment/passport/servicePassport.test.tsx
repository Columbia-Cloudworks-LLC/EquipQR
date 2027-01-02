import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import EquipmentTagPage from './EquipmentTagPage';
import { ReleasePanel } from './ReleasePanel';
import { hourLabel, localInputTime, resolveTag, type Chapter } from './servicePassport';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), signedIn: false, online: true, download: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: mocks.signedIn ? { id: 'actor' } : null, isLoading: false }) }));
vi.mock('@/hooks/useBrowserOnline', () => ({ useBrowserOnline: () => mocks.online }));
vi.mock('@/hooks/useSession', () => ({ useSession: () => ({
  sessionData: { organizations: [
    { id: 'org', name: 'New shop', userRole: 'admin', userStatus: 'active' },
    { id: 'other', name: 'Other shop', userRole: 'owner', userStatus: 'active' },
    { id: 'member', name: 'No control', userRole: 'member', userStatus: 'active' },
    { id: 'support', name: 'Support', userRole: 'admin', userStatus: 'active', isSupportAccess: true },
  ] },
}) }));
vi.mock('../pages/EquipmentQRScan', () => ({
  default: ({ resolved }: { resolved?: { equipmentId: string } }) => <div>Internal {resolved?.equipmentId ?? 'offline'}</div>,
}));
vi.mock('./passportPDF', () => ({ passportPDF: () => ({ save: mocks.download }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const chapter: Chapter = {
  make: 'Fabrikam', model: 'Q4', serialEnding: '5W81', since: '2026-01-10T13:00:00Z',
  until: '2026-12-12T19:20:00Z', startHours: null, endHours: 2481, shop: 'Original shop',
  events: [{ date: '2026-02-18', category: 'Preventive maintenance', hours: 1820, pmCompleted: true, parts: ['OIL-251'] }],
};
const machine = { id: 'eq', organization_id: 'shop', manufacturer: 'Fabrikam', model: 'Q4', serial_number: 'AB5W81' };

function scan() {
  render(<MemoryRouter initialEntries={['/qr/equipment/sticker?org=old']}>
    <Routes><Route path="/qr/equipment/:equipmentId" element={<EquipmentTagPage />} /></Routes>
  </MemoryRouter>);
}
function controls(customer = false, due?: string, trade?: 'sold' | 'stock') {
  render(<QueryClientProvider client={new QueryClient()}>
    <ReleasePanel machine={machine} shop="Original shop" admin status={{
      state: due ? 'scheduled' : 'active', chapters: [], since: '2020-05-18T09:00:00Z', customer, due, trade,
    }} />
  </QueryClientProvider>);
}
const reply = (data: object) => mocks.rpc.mockResolvedValueOnce({ data, error: null });
const button = (name: string) => screen.getByRole('button', { name });
const unlock = async () => {
  fireEvent.change(await screen.findByLabelText('Last 4 of serial or PIN'), { target: { value: '5w81' } });
  fireEvent.click(button('View service history'));
};

describe('Servicing organization handoff', () => {
  beforeEach(() => {
    mocks.signedIn = false;
    mocks.online = true;
    vi.clearAllMocks();
  });

  it('shows a private scan without loading live details', async () => {
    reply({ state: 'private' });
    scan();
    expect(await screen.findByText('Private service records')).toBeInTheDocument();
    expect(button('Request access')).toBeEnabled();
    expect(button('Sign in')).toBeEnabled();
    expect(screen.queryByText(/Internal/)).not.toBeInTheDocument();
  });

  it('sends an explicit requestor access request after sign in', async () => {
    mocks.signedIn = true;
    reply({ state: 'private' });
    reply({});
    scan();
    fireEvent.click(await screen.findByLabelText(/and request service/));
    fireEvent.click(button('Request access'));
    expect(await screen.findByText(/Request sent/)).toBeInTheDocument();
    expect(mocks.rpc).toHaveBeenLastCalledWith('request_equipment_access', { p_tag: 'sticker', p_role: 'requestor' });
  });

  it('honors the current custodian over stale URL parameters', async () => {
    mocks.signedIn = true;
    reply({ state: 'tracked', equipmentId: 'new-id', organizationId: 'second' });
    scan();
    expect(await screen.findByText('Internal new-id')).toBeInTheDocument();
  });

  it('retains offline behavior for signed-in technicians', () => {
    mocks.signedIn = true;
    mocks.online = false;
    scan();
    expect(screen.getByText('Internal offline')).toBeInTheDocument();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('still uses the offline lookup when the browser has no route to the server', async () => {
    mocks.signedIn = true;
    mocks.rpc.mockResolvedValueOnce({ error: { message: 'Failed to fetch' }, data: null });
    scan();
    expect(await screen.findByText('Internal offline')).toBeInTheDocument();
  });

  it('displays rate limits and keeps failed responses locked', async () => {
    reply({ state: 'locked' });
    reply({ state: 'invalid' });
    reply({ state: 'limited' });
    scan();
    await unlock();
    expect(await screen.findByRole('alert')).toHaveTextContent(/match/);
    await unlock();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('15 minutes'));
    expect(screen.queryByText('Download PDF')).not.toBeInTheDocument();
  });

  it('strips unrecognized inspection fields and displays only structured counts', async () => {
    const events = [{ ...chapter.events[0], inspection: { '1': 3, '4': 1, notes: 'secret' } }];
    reply({ state: 'verified', proof: null, claimable: false, chapters: [{ ...chapter, events }] });
    const result = await resolveTag('sticker', false, '5W81');
    expect(JSON.stringify(result)).not.toContain('secret');
    if (result.state !== 'verified') throw new Error('Missing chapter');
    const { PassportHistory } = await import('./PassportHistory');
    render(<PassportHistory chapters={result.chapters} />);
    expect(screen.getByText(/OK \(3\)/)).toHaveTextContent('Requires immediate repairs (1)');
  });

  it('exports verified chapters without a login and discards non-allowlisted keys', async () => {
    const data = { state: 'verified', proof: null, claimable: true, chapters: [{ ...chapter, notes: 'private', price: 999 }] };
    reply(data);
    expect(await resolveTag('sticker', false, '5W81')).toEqual({ ...data, chapters: [chapter] });
    reply({ state: 'locked' });
    reply(data);
    scan();
    await unlock();
    expect(await screen.findByText(/OIL-251/)).toBeInTheDocument();
    expect(screen.getByText('Hours unavailable')).toBeInTheDocument();
    fireEvent.click(button('Download PDF'));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledWith('EquipQR-service-history.pdf'));
    expect(mocks.rpc).toHaveBeenLastCalledWith('resolve_service_tag', { p_tag: 'sticker', p_history: false, p_suffix: '5W81' });
  });

  it('requires fresh consent per organization and sends the bound proof', async () => {
    mocks.signedIn = true;
    reply({ state: 'locked' });
    reply({ state: 'verified', proof: 'one-use', claimable: true, chapters: [chapter] });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'expired' } });
    scan();
    await unlock();
    const org = await screen.findByLabelText('New servicing organization');
    expect(screen.queryByText('No control')).toBeNull();
    expect(screen.queryByText('Support')).toBeNull();
    fireEvent.change(org, { target: { value: 'org' } });
    const claim = button('Claim tag and continue history');
    expect(claim).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/I confirm that New shop/));
    expect(claim).toBeEnabled();
    fireEvent.change(org, { target: { value: 'other' } });
    expect(claim).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/I confirm that Other shop/));
    fireEvent.click(claim);
    expect(await screen.findByRole('alert')).toHaveTextContent('expired');
    expect(mocks.rpc).toHaveBeenLastCalledWith('claim_service_tag', {
      p_tag: 'sticker', p_org: 'other', p_proof: 'one-use', p_accepted: true,
    });
  });

  it('keeps inventory private and allows cancellation of an older schedule', () => {
    controls(false, '2099-05-01T12:00:00Z', 'stock');
    expect(screen.getByText(/Keep tracking the machine during rentals/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reschedule' })).toBeNull();
    expect(button('Cancel release')).toBeEnabled();
  });

  it('requires a fresh buyer preview for a sold unit when disclosure changes', async () => {
    controls(false, undefined, 'sold');
    fireEvent.click(button('Release tag'));
    fireEvent.click(screen.getByLabelText('Release now'));
    fireEvent.click(screen.getByLabelText(/I have permission/));
    expect(button('Stop tracking and release now')).toBeDisabled();
    reply({ state: 'active', chapters: [chapter] });
    fireEvent.click(button('Preview buyer history'));
    const preview = await screen.findByRole('region', { name: 'Buyer preview' });
    expect(within(preview).getByText(/OIL-251/)).toBeInTheDocument();
    expect(within(preview).queryByText('Download PDF')).toBeNull();
    expect(mocks.rpc).toHaveBeenCalledWith('manage_service_tag', expect.objectContaining({
      p_action: 'preview', p_badge: false, p_inspection: false,
    }));
    fireEvent.click(screen.getByLabelText(/I have permission/));
    expect(button('Stop tracking and release now')).toBeEnabled();
    fireEvent.click(screen.getByLabelText(/Show “Serviced by/));
    expect(button('Stop tracking and release now')).toBeDisabled();
    expect(screen.queryByRole('region', { name: 'Buyer preview' })).toBeNull();
  });

  it('requires an additional authorization for customer equipment', async () => {
    controls(true);
    fireEvent.click(button('Release tag'));
    fireEvent.click(screen.getByLabelText('Release now'));
    fireEvent.click(screen.getByLabelText(/I have permission/));
    expect(button('Stop tracking and release now')).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/customer authorized/));
    reply({ state: 'archived' });
    fireEvent.click(button('Stop tracking and release now'));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('manage_service_tag', expect.objectContaining({
      p_equipment: 'eq', p_org: 'shop', p_action: 'release', p_approved: true, p_customer_approved: true, p_badge: false,
    })));
  });

  it('requires renewed permission when adding checklist totals to a release', async () => {
    controls();
    fireEvent.click(button('Release tag'));
    fireEvent.click(screen.getByLabelText('Release now'));
    const counts = screen.getByLabelText(/Include PM inspection counts/);
    expect(counts).not.toBeChecked();
    fireEvent.click(screen.getByLabelText(/I have permission/));
    fireEvent.click(counts);
    expect(screen.getByLabelText(/I have permission/)).not.toBeChecked();
    fireEvent.click(screen.getByLabelText(/I have permission/));
    reply({ state: 'archived' });
    fireEvent.click(button('Stop tracking and release now'));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('manage_service_tag',
      expect.objectContaining({ p_inspection: true, p_approved: true })));
  });

  it('uses a local date and refuses a past release', async () => {
    controls();
    fireEvent.click(button('Release tag'));
    fireEvent.change(screen.getByLabelText(/Release time/), { target: { value: '2020-01-01T01:30' } });
    fireEvent.click(screen.getByLabelText(/I have permission/));
    fireEvent.click(button('Schedule release'));
    expect(await screen.findByRole('alert')).toHaveTextContent('future');
    expect(mocks.rpc).not.toHaveBeenCalled();
    reply({ state: 'scheduled' });
    fireEvent.change(screen.getByLabelText(/Release time/), { target: { value: '2099-07-01T11:15' } });
    fireEvent.click(button('Schedule release'));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('manage_service_tag', expect.objectContaining({
      p_due: new Date('2099-07-01T11:15').toISOString(),
    })));
    expect(localInputTime(new Date('2099-07-01T11:15').toISOString())).toBe('2099-07-01T11:15');
    expect(hourLabel(0)).toBe('0 h');
  });

  it('cancels only the schedule the user reviewed', async () => {
    const due = '2099-01-12T00:30:00Z';
    controls(false, due);
    fireEvent.click(button('Cancel release'));
    reply({ state: 'active' });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel release' }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('manage_service_tag', expect.objectContaining({
      p_action: 'cancel', p_expected_due: due,
    })));
  });
});
