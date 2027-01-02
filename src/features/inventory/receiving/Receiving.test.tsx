import { BulkReview } from './BulkReview';
import { ReceiptGuide } from './ReceiptGuide';
import { runBatch } from './client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Labels } from './Labels';
import { Count } from './Count';
import { parseSheet } from './manifestCsv';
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
  it('keeps hundreds of rows on the existing receipt with per-tag errors and unique replay keys', async () => {
    const rows = Array.from({ length: 251 }, (_, i) => ({
      action: 'receive' as const,
      tag: 'P' + i,
      params: { id: String(i) },
    }));
    rpc
      .mockResolvedValueOnce({
        data: rows.slice(0, 250).map((_, i) => (i === 13 ? { error: 'Check bin' } : { saved: true })),
      })
      .mockResolvedValueOnce({ data: [{ replayed: true }] });
    expect(await runBatch('org', job, rows)).toEqual(['P13 · Check bin']);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(
      new Set(
        rpc.mock.calls[0][1].p_params.rows.map((r: { params: { request: string } }) => r.params.request)
      ).size
    ).toBe(250);
    await expect(runBatch('org', job, rows, true)).rejects.toThrow('250 lots');
  });

  it('carries the last successful approval per SKU across all pages', async () => {
    const rows = Array.from({ length: 501 }, (_, i) => ({
      action: 'approve' as const,
      tag: 'P' + i,
      item: [0, 249, 250, 500].includes(i) ? 'filter' : 'hose',
      params: { id: String(i) },
    }));
    rpc.mockImplementation((_name, { p_params }) => ({
      data: p_params.rows.map((r: { params: { id: string } }) =>
        r.params.id === '249' ? { error: 'Check label' } : { saved: true }
      ),
    }));
    expect(await runBatch('org', job, rows)).toEqual(['P249 · Check label']);
    const [a, b, c] = rpc.mock.calls.map((args) => args[1].p_params.rows);
    expect(a[0].priorApproval).toBeUndefined();
    expect(b[0].priorApproval).toBe(a[0].params.request);
    expect(b[1].priorApproval).toBe(a[248].params.request);
    expect(c[0].priorApproval).toBe(b[0].params.request);
    expect(c[0].params).not.toHaveProperty('priorApproval');
  });

  it('separates alternates from exact identifiers and keeps serials and variances outside bulk approval', async () => {
    const w = setup();
    w.catalog = JSON.parse(
      JSON.stringify([
        {
          id: 'inv',
          sku: 'A',
          name: 'Filter',
          part_identifiers: [{ norm_value: 'GN-22' }],
          crossReferences: [{ number: 'us2200', group: 'Fit', verified: true }],
        },
      ])
    );
    const base = { ...w.data.lots[0], expected: 24, label: 'pending' };
    w.data.lots = ['GN22', 'US-2200', 'OTHER', 'SER', 'SHORT'].map((sku, i) => ({
      ...base,
      id: 'lot-' + i,
      tag: 'Lot ' + i,
      item: i === 0 ? 'inv' : null,
      expected: i === 4 ? 25 : 24,
      data: { ...base.data, sku, serial: i === 3 ? '001' : '' },
    }));
    render(<BulkReview w={w} choose={vi.fn()} />);
    fireEvent.click(screen.getByText('Select 2 eligible'));
    expect(screen.getByText('Possible substitute', { selector: 'strong' })).toBeVisible();
    expect(screen.getByLabelText('Approve Lot 1')).toBeDisabled();
    expect(screen.getByLabelText('Approve Lot 3')).toBeDisabled();
    expect(screen.getByLabelText('Approve Lot 4')).toBeDisabled();
    change('Inspection result', 'Sealed');
    change('Equipment fit or general use', 'Fleet service');
    change('Reason for keeping', 'Restock');
    change('Shop bin (blank keeps current bins)', 'B-01');
    fireEvent.click(screen.getByLabelText(/I checked every selected/));
    rpc.mockResolvedValueOnce({ data: [{ saved: true }, { error: 'Stock changed' }] });
    fireEvent.click(screen.getByText('Approve 2 lots for shop'));
    await screen.findByText('Lot 2 · Stock changed');
    expect(rpc.mock.calls[0][1].p_params.rows[0].params.decision).toMatchObject({
      create: 'false',
      destination: 'B-01',
      finalLabels: 'true',
      keep: '24',
    });
  });

  it('requires a decision on unknown repeat scans and preserves zeros', () => {
    render(<Manifest w={setup()} />);
    const scan = screen.getByLabelText('Scan number and press Enter');
    const append = () => {
      fireEvent.change(scan, { target: { value: '000445008899' } });
      fireEvent.keyDown(scan, { key: 'Enter' });
    };
    append();
    append();
    expect(screen.queryByText('Import 2 ready rows')).toBeNull();
    fireEvent.click(screen.getByText('Confirm separate lots'));
    expect(screen.getByText('Import 2 ready rows')).toBeEnabled();
    append();
    expect(screen.queryByText('Import 3 ready rows')).toBeNull();
    fireEvent.click(screen.getByText('Count together as one nonserialized lot'));
    expect(screen.getByText('Import 1 ready row')).toBeEnabled();
    const sheet = parseSheet(screen.getByLabelText<HTMLTextAreaElement>('Manifest').value);
    expect(sheet.rows[0][sheet.headers.indexOf('quantity')]).toBe('3');
    expect(sheet.rows[0][sheet.headers.indexOf('barcode')]).toBe('000445008899');
  });

  it('supports rapid scans, one-lot increments, undo and quantity entry without crossing bins', () => {
    const w = setup();
    w.catalog = JSON.parse('[{"id":"i","sku":"GN-22","name":"Filter"}]');
    render(<Manifest w={w} />);
    const scan = screen.getByLabelText('Scan number and press Enter');
    const enter = () => {
      fireEvent.change(scan, { target: { value: 'GN22' } });
      fireEvent.keyDown(scan, { key: 'Enter' });
    };
    change('Scan mode', 'Increment one confirmed lot');
    change('Confirmed lot tag', 'Box1');
    enter();
    enter();
    expect(screen.getByLabelText('quantity row 1')).toHaveValue('2');
    expect(scan).toHaveFocus();
    fireEvent.click(screen.getByText('Undo last entry'));
    expect(screen.getByLabelText('quantity row 1')).toHaveValue('1');
    change('Bin default', 'B-01');
    enter();
    expect(screen.getByText(/Different part/)).toBeVisible();
    change('Scan mode', 'Enter quantity');
    enter();
    change('Packs and Enter', '5');
    fireEvent.keyDown(screen.getByLabelText('Packs and Enter'), { key: 'Enter' });
    expect(screen.getByLabelText('quantity row 2')).toHaveValue('5');
    expect(screen.getByLabelText('bin row 2')).toHaveValue('B-01');
  });

  it('keeps mapped supplier cells and row decisions when scanning loose finds', () => {
    const w = setup();
    render(<Manifest w={w} />);
    fireEvent.click(screen.getByText('Use header template'));
    expect(screen.getByLabelText('Scan number and press Enter')).toBeVisible();
    change(
      'Manifest',
      'source,tag,bin,supplier number,expected,notes,quantity\nC2,PO1,B-01,0008,10,"large, box",8'
    );
    change('supplier number', 'sku');
    change('Match PO1', 'skip');
    const scan = screen.getByLabelText('Scan number and press Enter');
    fireEvent.change(scan, { target: { value: '000331' } });
    fireEvent.keyDown(scan, { key: 'Enter' });
    const sheet = parseSheet((screen.getByLabelText('Manifest') as HTMLTextAreaElement).value);
    expect(sheet.rows[0].slice(0, 7)).toEqual(['C2', 'PO1', 'B-01', '0008', '10', 'large, box', '8']);
    expect(sheet.rows[1][sheet.headers.indexOf('barcode')]).toBe('000331');
    expect(screen.getByLabelText('supplier number')).toHaveValue('sku');
    expect(screen.getByLabelText('Match PO1')).toHaveValue('skip');
    fireEvent.click(screen.getByText('Undo last entry'));
    expect(screen.getByLabelText('Match PO1')).toHaveValue('skip');
  });

  it('retains omitted values and prior decisions on a partial supplier sheet when scanning or editing', () => {
    const w = setup();
    const lot = w.data.lots[0];
    lot.item = 'part';
    w.data.lots.push({
      ...lot,
      id: 'other',
      tag: 'TAG-2',
      item: null,
      qty: 1,
      expected: 1,
      data: { sku: '0002', condition: 'opened', serial: '00077', quantity: '1', pack: '1', measure: 'each' },
    });
    render(<Manifest w={w} />);
    change('Manifest', 'source,tag,bin\nC1,TEST-1,A-02\nC1,TAG-2,B-01');
    expect(screen.getByText('Already received')).toBeVisible();
    change('Resolve TAG-2', 'correct');
    change('Correction reason TAG-2', 'Found in next bin');
    const scan = screen.getByLabelText('Scan number and press Enter');
    fireEvent.change(scan, { target: { value: '000331' } });
    fireEvent.keyDown(scan, { key: 'Enter' });
    expect(screen.queryByText(/Linked part changed/)).toBeNull();
    expect(screen.getByText('Already received')).toBeVisible();
    expect(screen.getByLabelText('Resolve TAG-2')).toHaveValue('correct');
    expect(screen.getByLabelText('Correction reason TAG-2')).toHaveValue('Found in next bin');
    expect(screen.getByLabelText('sku row 1')).toHaveValue('0012');
    expect(screen.getByLabelText('pack row 1')).toHaveValue('12');
    expect(screen.getByLabelText('quantity row 1')).toHaveValue('2');
    expect(screen.getByLabelText('condition row 1')).toHaveValue('sealed');
    expect(screen.getByLabelText('serial row 2')).toHaveValue('00077');
    fireEvent.click(screen.getByText('Undo last entry'));
    expect(screen.getByLabelText('Correction reason TAG-2')).toHaveValue('Found in next bin');
    change('bin row 1', 'B-01');
    expect(screen.getByLabelText('serial row 2')).toHaveValue('00077');
    expect(screen.getByLabelText('Resolve TAG-2')).toHaveValue('correct');
    change('serial row 2', '');
    expect(screen.getByText(/00077 → blank/)).toBeVisible();
    expect(screen.getByLabelText('Resolve TAG-2')).not.toHaveValue('correct');
  });

  it('does not offer an identical serial in both containers for import', () => {
    render(<Manifest w={setup()} />);
    change(
      'Manifest',
      'source,tag,bin,sku,quantity,serial\nC1,A1,A-02,CABLE1,1,SN-009\nC2,B2,B-01,CABLE1,1,sn009'
    );
    expect(screen.getByText('Duplicate serial number')).toBeVisible();
    expect(screen.getByText(/Check the earlier row A1/)).toBeVisible();
    expect(screen.getByText('Import 1 ready row')).toBeEnabled();
    change('serial row 2', 'SN-010');
    expect(screen.getByText('Import 2 ready rows')).toBeEnabled();
  });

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
  it('opens only the selected tag when other tags share its prefix', () => {
    const w = setup();
    const focus = w.data.lots[0];
    w.data.lots.push({ ...focus, id: 'sibling', tag: focus.tag + '0' });
    render(
      <MemoryRouter>
        <Labels w={w} focus={focus} />
      </MemoryRouter>
    );
    expect(screen.getByText('Select 1 match')).toBeVisible();
    change('Filter by container, tote, bin or lot', '');
    expect(screen.getByText('Select 2 matches')).toBeVisible();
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
  it('links conflicting tags to their lot even after posting and label verification', () => {
    const w = setup();
    Object.assign(w.data.lots[0], { approved_at: '2026-12-31', approved_by: 'user', label: 'verified' });
    w.data.priorLots = [{
      id: 'earlier', job: 'other', title: 'First load', keys: [], restricted: true,
      tag: 'TEST-1', claimed: '2026-12-30',
    }];
    const choose = vi.fn();
    const guide = render(<ReceiptGuide w={w} manager currentStep="Lots" goto={choose} />);
    expect(screen.getByText(/1 lot · 0 to count · 1 to review/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Next · Decisions' }));
    expect(choose).toHaveBeenCalledWith('Decisions', undefined);
    guide.unmount();
    const report = render(<Report w={w} choose={choose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review TEST-1' }));
    expect(choose).toHaveBeenCalledWith(id);
    change('Container · blank for all', 'C2');
    expect(screen.queryByText('Conflicting tags')).toBeNull();
    report.unmount();

    render(<BulkReview w={w} choose={choose} />);
    expect(screen.getByText('Conflicting tag', { selector: 'strong' })).toBeVisible();
    expect(screen.getByRole('checkbox', { name: 'Approve TEST-1' })).toBeDisabled();
    expect(screen.getByText('1 needs individual review')).toBeVisible();
  });

  it('describes a single active device and a single outstanding lot in the summary', () => {
    render(<Report w={setup()} choose={vi.fn()} />);
    expect(screen.getByText(/Preliminary/)).toHaveTextContent(
      '2 open containers · 1 active device · 1 lot needs approval or labels.',
    );
  });

  it('keeps approvals preliminary until the devices and both containers sign off', () => {
    const w = setup();
    w.data.devices = [];
    w.data.asOf = '2026-12-31';
    Object.assign(w.data.lots[0], { approved_at: '2026-12-31', approved_by: 'user', label: 'verified' });
    w.data.people = { user: 'Alex' };
    const display = render(<Report w={w} choose={vi.fn()} />);
    expect(screen.getByText(/Preliminary/)).toHaveTextContent('2 open containers');
    w.job.closed = ['C1', 'C2'];
    display.rerender(<Report w={w} choose={vi.fn()} />);
    expect(screen.getByText(/Final ·/)).toBeInTheDocument();
    w.online = false;
    display.rerender(<Report w={w} choose={vi.fn()} />);
    expect(screen.getByText(/Preliminary/)).toHaveTextContent('Reconnect');
  });
  it('shows unposted stock on hold and limits totals to the chosen container', () => {
    const w = setup();
    render(<Report w={w} choose={vi.fn()} />);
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
  it('recovers the identity of a legacy listing without changing its package or cancelling it', async () => {
    const w = setup();
    const l = w.data.lots[0];
    l.approved_at = '2026-12-30';
    l.sale_status = 'listed';
    l.listing = 'Existing';
    l.label = 'verified';
    l.decision = {
      sell: '24',
      test: 'Pass',
      price: '100',
      fees: '0',
      shipping: '0',
      packing: '0',
      labour: '0',
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Review w={w} lot={l} choose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(screen.getByText('Review listing identity'));
    expect(screen.queryByLabelText('Packed weight with units')).toBeNull();
    const save = screen.getByText('Save listing identity');
    expect(save).toBeDisabled();
    change('Listing brand', 'Supplier');
    change('Manufacturer part number for listing', 'OEM-098');
    fireEvent.click(save);
    await waitFor(() => expect(w.refresh).toHaveBeenCalledOnce());
    const payload = rpc.mock.calls.find(([, value]) => value.p_action === 'packet')?.[1].p_params;
    expect(payload).toMatchObject({
      listingBrand: 'Supplier',
      listingMpn: 'OEM-098',
      id: l.id,
      version: l.version,
    });
    expect(payload).not.toHaveProperty('weight');
    expect(payload).not.toHaveProperty('dimensions');
    expect(payload).not.toHaveProperty('photo');
  });

  it('refreshes a sale shipped in another session before creating a listing draft', async () => {
    const w = setup();
    const l = w.data.lots[0];
    l.approved_at = '2026-12-30';
    l.label = 'verified';
    l.sale_status = 'reserved';
    l.decision = {
      sell: '24',
      test: 'Pass',
      price: '100',
      fees: '0',
      shipping: '0',
      packing: '0',
      labour: '0',
    };
    Object.assign(l.data, {
      manufacturer: 'Example',
      mpn: '0012',
      photos: 'photo',
      weight: '1lb',
      dimensions: '2x2x2',
    });
    const client = new QueryClient();
    client.setQueryData(
      ['receipt-photos', w.org, l.id, l.data.photos],
      [{ path: 'photo', signedUrl: '/fixture.png' }]
    );
    const errors = vi.fn();
    w.run = async (fn) => {
      await fn().catch(errors);
    };
    rpc.mockResolvedValue({
      data: { ...w.data, lots: [{ ...l, version: l.version + 1, sale_status: 'shipped' }] },
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Review w={w} lot={l} choose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const image = screen.getByAltText('Inspection evidence 1');
    Object.defineProperties(image, {
      naturalWidth: { value: 1, configurable: true },
      naturalHeight: { value: 1, configurable: true },
    });
    fireEvent.load(image);
    expect(screen.queryByLabelText('Share photo 1')).toBeNull();
    Object.defineProperties(image, { naturalWidth: { value: 640 }, naturalHeight: { value: 480 } });
    fireEvent.load(image);
    fireEvent.click(screen.getByLabelText('Share photo 1'));
    expect(screen.getByText('Download listing draft')).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/I can see the markings/));
    const draft = screen.getByText('Download listing draft');
    expect(draft).toBeEnabled();
    fireEvent.click(draft);
    await waitFor(() =>
      expect(errors).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('Sale changed') })
      )
    );
    expect(w.refresh).toHaveBeenCalledOnce();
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

describe('manifest reconciliation and warehouse scanning', () => {
  it('retains scans and match decisions across tabs and records unposted rows', async () => {
    const w = setup();
    const notify = vi.fn();
    const screenFor = (visible: boolean) => <Manifest w={w} visible={visible} notify={notify} />;
    const display = render(screenFor(true));
    await screen.findByLabelText('Manifest');
    const input = 'source,tag,bin,barcode,quantity\nC1,ONE,A-02,00012,1\nC1,TWO,A-02,00022,3';
    change('Manifest', input);
    change('Match TWO', 'skip');
    display.rerender(screenFor(false));
    display.rerender(screenFor(true));
    expect(screen.getByLabelText('Manifest')).toHaveValue(input);
    expect(screen.getByLabelText('Match TWO')).toHaveValue('skip');
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith(
        'receive_inventory',
        expect.objectContaining({
          p_action: 'manifest',
          p_params: expect.objectContaining({
            remaining: 1,
            outcomes: [
              expect.objectContaining({ state: 'pending', tag: 'ONE', row: 2 }),
              expect.objectContaining({ state: 'skipped', tag: 'TWO', row: 3 }),
            ],
            draft: expect.objectContaining({ text: input }),
          }),
        })
      )
    );
    expect(screen.getByText(/1 skipped · 1 unposted/)).toBeVisible();
    change('Manifest', input + '\nC1,THREE,A-02,00033,1');
    expect(screen.getByLabelText('Match TWO')).toHaveValue('skip');
    fireEvent.click(screen.getByLabelText(/Show only unposted/));
    expect(screen.queryByLabelText('Match TWO')).toBeNull();
    expect(screen.getByLabelText('Match THREE')).toBeVisible();
  });

  it('retries a lost manifest response with the identical request and no extra write', async () => {
    const w = setup();
    rpc.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } });
    render(<Manifest w={w} notify={vi.fn()} />);
    await screen.findByLabelText('Manifest');
    change('Manifest', 'source,tag,bin\nC1,ONE,A-02');
    fireEvent.click(await screen.findByText('Retry save'));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
    await waitFor(() => expect(store.has(scope(w.user, w.org, job) + 'manifest')).toBe(false));
  });

  it('recovers the uncertain save before sending newer local changes after a restart', async () => {
    const w = setup();
    const first = 'source,tag,bin\nC1,ONE,A-02';
    const next = first + '\nC1,TWO,A-02';
    const notify = vi.fn();
    rpc.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } });
    const view = render(<Manifest w={w} notify={notify} />);
    await screen.findByLabelText('Manifest');
    change('Manifest', first);
    await screen.findByText('Retry save');
    view.rerender(<Manifest w={{ ...w, online: false }} notify={notify} />);
    change('Manifest', next);
    view.unmount();
    render(<Manifest w={w} notify={notify} />);
    await waitFor(() => expect(screen.getByLabelText('Manifest')).toHaveValue(next));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(3));
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
    const original = rpc.mock.calls[0][1].p_params;
    expect(rpc.mock.calls[2][1].p_params).toMatchObject({
      base: original.request, draft: { text: next }, remaining: 2,
    });
    expect(rpc.mock.calls[2][1].p_params.request).not.toBe(original.request);
  });

  it('allows a correction after a definitive server rejection', async () => {
    rpc.mockResolvedValueOnce({ error: { code: 'P0001', message: 'Check manifest size and open containers' } });
    render(<Manifest w={setup()} notify={vi.fn()} />);
    await screen.findByLabelText('Manifest');
    change('Manifest', 'source,tag,bin\nC1,ONE,A-02');
    await screen.findByText('Retry save');
    const corrected = 'source,tag,bin\nC2,TWO,A-02';
    change('Manifest', corrected);
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    expect(rpc.mock.calls[1][1].p_params).toMatchObject({ base: null, draft: { text: corrected } });
  });

  it('recovers a conflicting sheet only after confirmation, then saves against the current revision', async () => {
    const w = setup();
    const local = 'source,tag,bin\nC1,LOCAL,A-02';
    const text = 'source,tag,bin\nC1,REMOTE,A-02';
    rpc.mockResolvedValueOnce({ error: { message: 'Manifest changed elsewhere.' } }).mockResolvedValueOnce({
      data: {
        ...w.data,
        revision: 'remote',
        remaining: 1,
        draft: { text, mapping: {}, accepted: {}, reasons: {} },
      },
    });
    render(<Manifest w={w} notify={vi.fn()} />);
    await screen.findByLabelText('Manifest');
    change('Manifest', local);
    const load = await screen.findByText('Load saved manifest');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    try {
      fireEvent.click(load);
      expect(screen.getByLabelText('Manifest')).toHaveValue(local);
      fireEvent.click(load);
      await waitFor(() => expect(screen.getByLabelText('Manifest')).toHaveValue(text));
      change('Match REMOTE', 'skip');
      await waitFor(() =>
        expect(rpc).toHaveBeenLastCalledWith(
          'receive_inventory',
          expect.objectContaining({
            p_action: 'manifest',
            p_params: expect.objectContaining({ base: 'remote', remaining: 0 }),
          })
        )
      );
    } finally {
      confirm.mockRestore();
    }
  });

  it('reports rows waiting for a decision after a partial upload', async () => {
    const w = setup();
    w.catalog = JSON.parse(
      '[{"id":"part","name":"Battery","sku":"BAT","crossReferences":[{"number":"us2200","group":"Battery","verified":false}]}]'
    );
    render(<Manifest w={w} />);
    change('Manifest', 'source,tag,bin,sku,barcode,quantity\nC1,ONE,A-02,NEW,,1\nC1,TWO,A-02,BAT,US-2200,3');
    expect(screen.getByText('Link unique exact matches')).toBeDisabled();
    fireEvent.click(screen.getByText('Import 1 ready row'));
    expect(await screen.findByText('1 received · 1 need review')).toBeVisible();
    expect(screen.getByLabelText('Match TWO')).toHaveValue('');
  });

  it('routes an unlinked cross-receipt carton back to the existing lot', () => {
    const w = setup();
    w.data.priorLots = [
      {
        id: 'earlier',
        job: 'other',
        title: 'First load',
        keys: ['part1'],
        restricted: true,
        tag: 'S-01',
        claimed: '2026-12-30',
      },
    ];
    render(<Manifest w={w} />);
    change('Manifest', 'source,tag,bin,sku,quantity\nC1,S01,A-02,PART-1,12');
    expect(screen.getByText(/Possible repeat receipt/)).toBeVisible();
    expect(screen.getByRole('link', { name: /First load/ })).toHaveAttribute(
      'href',
      expect.stringContaining('lot=earlier')
    );
    expect(screen.getByText(/0 ready · 1 need review/)).toBeVisible();
    change('Delivery reference S01', 'BOL-22');
    expect(screen.getByText(/1 ready · 0 need review/)).toBeVisible();
  });

  it('keeps a split lot in both print queues and selects just the requested purpose', () => {
    const w = setup();
    Object.assign(w.data.lots[0], {
      label: 'pending',
      destinations: [
        { purpose: 'HOLD', bin: 'A-02', qty: 4 },
        { purpose: 'SHOP', bin: 'B-01', qty: 6 },
      ],
    });
    render(
      <MemoryRouter>
        <Labels w={w} />
      </MemoryRouter>
    );
    change('Label quantity', 'Per piece');
    fireEvent.click(screen.getByText('Select final labels (1)'));
    expect(screen.getByText(/6 labels for open/)).toBeVisible();
    fireEvent.click(screen.getByText('Select hold labels (1)'));
    expect(screen.getByText(/4 labels for open/)).toBeVisible();
  });

  it('serializes two scans of the same lot and retains a rejected sticker across the save', async () => {
    const w = setup();
    const l = w.data.lots[0];
    l.stickers = [1, 2].map((copy) => ({ bin: 'A-02', copy, qty: 12, state: 'printed', purpose: 'SHOP' }));
    render(
      <MemoryRouter>
        <Labels w={w} />
      </MemoryRouter>
    );
    const scan = (v: string) => {
      change('Scan bin or placed sticker', v);
      fireEvent.keyDown(screen.getByLabelText('Scan bin or placed sticker'), { key: 'Enter' });
    };
    const code = (copy: number) => 'https://preview.equipqr.app' + tagPath(job, id, copy);
    scan('A-02');
    scan(code(1));
    scan(code(1));
    scan(code(2));
    scan(code(99));
    await waitFor(() => expect(w.refresh).toHaveBeenCalled());
    expect(rpc.mock.calls.map((c) => [c[1].p_params.copy, c[1].p_params.version])).toEqual([
      [1, 3],
      [2, 4],
    ]);
    expect(screen.getByText(/TEST-1 #1 · already scanned/)).toBeVisible();
    expect(screen.getByText(/TEST-1 #\? · already scanned/)).toBeVisible();
    expect(screen.getByText(/Verified TEST-1/)).toBeVisible();
    scan(code(1));
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
