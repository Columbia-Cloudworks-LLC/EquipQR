import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Labels } from './Labels';
import { Count } from './Count';
import { Manifest } from './Manifest';
import { Report } from './Report';
import { Review } from './Review';
import { tagPath } from './printing';
import { snapshot, type Work } from './model';
import { queued, scope } from './client';

const { rpc, store } = vi.hoisted(() => ({ rpc: vi.fn(), store: new Map<string, string>() }));
vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({ formatDateTime: (v: string) => v }),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));
vi.mock('idb-keyval', () => ({
  keys: async () => [...store.keys()],
  get: async (k: string) => store.get(k),
  set: async (k: string, v: string) => {
    store.set(k, v);
  },
  del: async (k: string) => {
    store.delete(k);
  },
}));
vi.mock('@/lib/offlineCipher', () => ({
  sealText: (user: string, k: string, v: string) => user + k + v,
  openText: (user: string, k: string, v: string) => v.slice(user.length + k.length),
}));
vi.mock('@/services/offlineBlobStore', () => ({
  deleteOfflineImageRefs: vi.fn(),
  stageOfflineImages: vi.fn(),
  loadOfflineImageFiles: async () => [],
}));

const job = '70000000-0000-0000-0000-000000000004',
  id = '70000000-0000-0000-0000-000000000006';
function setup(): Work {
  const data = snapshot.parse({
    manager: true,
    jobs: [{ id: job, title: 'Winter', containers: ['C1', 'C2'], counters: [], closed: [] }],
    bins: ['A-02', 'B-01'],
    devices: ['phone'],
    mine: ['phone'],
    events: [],
    lots: [
      {
        id,
        tag: 'TEST-1',
        container: 'C1',
        bin: 'A-02',
        unit: 'ea',
        qty: 24,
        expected: 25,
        version: 3,
        data: {
          condition: 'sealed',
          sku: '0012',
          name: 'Filter',
          quantity: '2',
          pack: '12',
          measure: 'each',
        },
        counted_by: 'counter',
        counted_at: '2026-12-30',
        item: null,
        approved_by: null,
        approved_at: null,
        copies: 2,
        label: 'applied',
        sale_status: 'none',
      },
    ],
  });
  return {
    data,
    job: data.jobs[0],
    org: 'org',
    user: 'user',
    catalog: [],
    online: true,
    busy: false,
    run: (fn) => fn(),
    send: vi.fn(),
    refresh: vi.fn().mockResolvedValue(undefined),
  };
}
beforeEach(() => {
  store.clear();
  rpc.mockReset().mockResolvedValue({ data: { saved: true } });
  localStorage.setItem('equipqr:receiving-device', 'phone');
});
afterEach(() => {
  cleanup();
  localStorage.removeItem('equipqr:receiving-device');
});
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });

describe('receiving screens', () => {
  it('compares converted stock, keeps unmapped fields and explicitly corrects the same version', async () => {
    const w = setup();
    render(<Manifest w={w} />);
    const header = 'source,tag,bin,quantity,pack,condition\nC1,TEST-1,A-02,2,';
    change('Manifest', header + '12,sealed');
    expect(screen.getByText('Already received')).toBeInTheDocument();
    change('Manifest', header + '6,damaged');
    expect(screen.getByText(/stock: 24 ea → 12 ea/)).toHaveTextContent('sealed → damaged');
    change('Resolve TEST-1', 'skip');
    expect(screen.getByText('Import 0 ready rows')).toBeDisabled();
    change('Resolve TEST-1', 'correct');
    expect(screen.getByText('Import 0 ready rows')).toBeDisabled();
    change('Correction reason TEST-1', 'Received revised packing slip');
    fireEvent.click(screen.getByText('Import 1 ready row'));
    await waitFor(() => expect(w.refresh).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith(
      'receive_inventory',
      expect.objectContaining({
        p_params: expect.objectContaining({
          id,
          version: 3,
          qty: 12,
          expected: 25,
          reason: 'Received revised packing slip',
          data: expect.objectContaining({ sku: '0012', pack: '6' }),
        }),
      })
    );
  });
  it('flags revised serials and does not offer to overwrite an approval', () => {
    const w = setup();
    Object.assign(w.data.lots[0], {
      qty: 1,
      approved_at: '2026-12-30',
      data: { serial: '00073', pack: '1', measure: 'each', quantity: '1' },
    });
    render(<Manifest w={w} />);
    change('Manifest', 'source,tag,bin,serial\nC1,TEST-1,A-02,00999');
    expect(screen.getByText(/00073 → 00999/)).toBeInTheDocument();
    expect(screen.getByText(/reverse for reinspection first/)).toBeInTheDocument();
    expect(screen.getByText('Import 0 ready rows')).toBeDisabled();
  });
  it('skips duplicate tags, maps column names and retains the source number', async () => {
    const w = setup();
    render(<Manifest w={w} />);
    change('Manifest', 'source,tag,bin,code,quantity,pack\nC2,T01,B-01,007,2,12\nC2,T01,A-02,007,1,12');
    change('code', 'sku');
    expect(screen.getByText(/duplicate tag/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Import 1 ready row'));
    await waitFor(() => expect(w.refresh).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith(
      'receive_inventory',
      expect.objectContaining({
        p_action: 'receive',
        p_params: expect.objectContaining({
          qty: 24,
          source: 'C2',
          data: expect.objectContaining({ sku: '007' }),
        }),
      })
    );
  });
  it('imports a serialized manifest as uncounted without copying the expected quantity', async () => {
    const w = setup();
    render(<Manifest w={w} />);
    change('Manifest', 'source,tag,bin,serial,expected,quantity\nC2,S01,B-01,00073,1,');
    fireEvent.click(screen.getByText('Import 1 ready row'));
    await waitFor(() => expect(w.refresh).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith(
      'receive_inventory',
      expect.objectContaining({
        p_action: 'receive',
        p_params: expect.objectContaining({
          qty: null,
          expected: 1,
          data: expect.objectContaining({ serial: '00073' }),
        }),
      })
    );
  });
  it('requires the current printed revision and matching bin', async () => {
    const w = setup();
    render(
      <MemoryRouter>
        <Labels w={w} />
      </MemoryRouter>
    );
    const verify = screen.getByText('Verify TEST-1');
    change('Lot QR link', 'https://preview.equipqr.app' + tagPath(job, id, 1));
    change('Bin code', 'A-02');
    expect(verify).toBeDisabled();
    change('Lot QR link', 'https://preview.equipqr.app' + tagPath(job, id, 2));
    change('Bin code', 'B-01');
    expect(screen.getByRole('alert')).toHaveTextContent(/Wrong bin/);
    expect(verify).toBeDisabled();
    change('Bin code', 'A-02');
    fireEvent.click(verify);
    await waitFor(() => expect(w.refresh).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith(
      'receive_inventory',
      expect.objectContaining({
        p_action: 'label',
        p_params: expect.objectContaining({ label: 'verified', copy: 2, scan: id, bin: 'A-02' }),
      })
    );
  });
  it('restores a draft, queues a count offline and keeps its request id when a sync fails', async () => {
    const w = setup();
    w.online = false;
    w.data.manager = false;
    const view = render(<Count w={w} done={vi.fn()} />);
    await waitFor(() => expect(screen.getByLabelText('Lot tag')).toBeEnabled());
    expect(screen.queryByLabelText('Expected stock units')).toBeNull();
    change('Lot tag', 'C1-1');
    change('Counted packs / length', '3');
    expect(store.has(scope('user', 'org', job) + 'draft:new')).toBe(true);
    view.unmount();
    const second = render(<Count w={w} done={vi.fn()} />);
    await screen.findByText(/Restored local draft/);
    fireEvent.click(screen.getByText('Save & next'));
    await screen.findByText(/1 pending/);
    expect(screen.getByText(/Waiting to sync/)).toBeInTheDocument();
    expect(screen.queryByText('Resolve conflict')).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    expect(await queued('someone', 'org', job)).toHaveLength(0);
    const request = (await queued('user', 'org', job))[0].line.request;
    w.online = true;
    second.rerender(<Count w={w} done={vi.fn()} />);
    rpc.mockResolvedValueOnce({ error: { message: 'Lot changed' } });
    fireEvent.click(screen.getByText('Sync counts'));
    await screen.findByText(/Lot changed/);
    expect(screen.getByText('Resolve conflict')).toBeInTheDocument();
    expect(screen.getByText('Finish counting')).toBeDisabled();
    fireEvent.click(screen.getByText('Sync counts'));
    await screen.findByText(/0 pending/);
    expect(rpc.mock.calls.map((c) => c[1].p_params.request)).toEqual([request, request]);
  });
  it('offers eligible stickers only in a mixed batch', () => {
    const w = setup();
    w.data.lots.push({
      ...w.data.lots[0],
      id: 'hose',
      tag: 'Hose',
      qty: 30,
      unit: 'in',
      data: { quantity: '2.5' },
    });
    render(
      <MemoryRouter>
        <Labels w={w} />
      </MemoryRouter>
    );
    change('Label quantity', 'Per pack');
    fireEvent.click(screen.getByText('Select 2 matches'));
    expect(screen.getByText(/Hose excluded/)).toBeInTheDocument();
    expect(screen.getByText('Print 1 lot to PDF')).toBeEnabled();
    expect(screen.getByText(/2 labels for open/)).toBeInTheDocument();
  });
  it('checks the bin and verifies only the scanned copy', async () => {
    const w = setup();
    const l = w.data.lots[0];
    l.stickers = [
      { bin: 'A-02', copy: 1, purpose: 'SHOP', qty: 12, state: 'applied' },
      { bin: 'B-01', copy: 2, purpose: 'SHOP', qty: 12, state: 'applied' },
    ];
    render(
      <MemoryRouter>
        <Labels w={w} />
      </MemoryRouter>
    );
    change('Lot QR link', 'https://preview.equipqr.app' + tagPath(job, id, 1));
    change('Bin code', 'B-01');
    expect(screen.getByText('Verify TEST-1 1')).toBeDisabled();
    change('Bin code', 'A-02');
    expect(screen.getByText('Verify TEST-1 2')).toBeDisabled();
    fireEvent.click(screen.getByText('Verify TEST-1 1'));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith(
        'receive_inventory',
        expect.objectContaining({ p_params: expect.objectContaining({ copy: 1, bin: 'A-02' }) })
      )
    );
  });
  it('keeps approvals preliminary until the devices and both containers sign off', () => {
    const w = setup();
    w.data.devices = [];
    w.data.asOf = '2026-12-31';
    Object.assign(w.data.lots[0], { approved_at: '2026-12-31', approved_by: 'user', label: 'verified' });
    w.data.people = { user: 'Alex' };
    const display = render(<Report w={w} />);
    expect(screen.getByText(/Preliminary/)).toHaveTextContent('2 open containers');
    w.job.closed = ['C1', 'C2'];
    display.rerender(<Report w={w} />);
    expect(screen.getByText(/Final ·/)).toBeInTheDocument();
    w.online = false;
    display.rerender(<Report w={w} />);
    expect(screen.getByText(/Preliminary/)).toHaveTextContent('Reconnect');
  });
  it('shows unposted stock on hold and limits totals to the chosen container', () => {
    const w = setup();
    render(<Report w={w} />);
    expect(screen.getByText(/24 ea counted/)).toHaveTextContent('24 hold');
    expect(screen.getByText(/Preliminary/)).toBeInTheDocument();
    change('Container · blank for all', 'C2');
    expect(screen.queryByText(/24 ea counted/)).toBeNull();
    expect(screen.getByText('Download owner CSV')).toBeDisabled();
  });
  it('lets a manager submit proposed quantities without posting a sale', () => {
    const w = setup();
    const l = w.data.lots[0];
    l.label = 'verified';
    l.expected = 24;
    l.proposal = {
      sell: '12',
      reason: 'No demand',
      test: 'Pass',
      comparison: 'Similar',
      asof: '2026-12-30',
      price: '40',
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Review w={w} lot={l} choose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText('Approve allocation')).toBeDisabled();
    fireEvent.click(screen.getByText('Save proposal'));
    expect(w.send).toHaveBeenCalledWith('propose', expect.objectContaining({ decision: l.proposal }));
  });
  it('separates only the held balance after an issue', () => {
    const w = setup();
    const l = w.data.lots[0];
    l.label = 'verified';
    l.approved_at = '2026-12-30T00:00:00Z';
    l.decision = { keep: '15', spares: '2', sell: '2', scrap: '1' };
    l.sale_status = 'reserved';
    l.positions = { 'A-02': 13 };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Review w={w} lot={l} choose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const split = screen.getByText('Separate held units');
    expect(split).toBeDisabled();
    change('Reinspection reason', 'Tested separately');
    fireEvent.click(split);
    expect(w.send).toHaveBeenCalledWith('split_hold', {
      id: l.id,
      version: 3,
      qty: 4,
      tag: 'H-TEST-1-3',
      reason: 'Tested separately',
    });
  });
  it('blocks release until the tag has been verified', () => {
    const w = setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Review w={w} lot={w.data.lots[0]} choose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText('Approve allocation')).toBeDisabled();
    expect(screen.getByText(/verify its label/)).toBeInTheDocument();
  });
});
