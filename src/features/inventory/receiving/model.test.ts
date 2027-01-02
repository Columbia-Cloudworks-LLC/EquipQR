import { conflictingLot, verifiedIdentity } from './claims';
import { proposal, quotePlan, missingPacket } from './economics';
import { replacementTags, printBatches, printRanges } from './labelPlan';
import { describe, it, expect } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { listingCsv, sellerArchive, usablePhoto } from './seller';
import { parseSheet, reconcileIds } from './manifestCsv';
import { sourceCsv, ownerCsv, decisionSummary, closeout } from './ownerCsv';
import {
  blankLine,
  count,
  normalized,
  receipt,
  allocation,
  validation,
  summarize,
  includesLot,
  variance,
  snapshot,
  type Lot,
} from './model';
import { prepareLabels, printTags } from './labelPlan';
import { completeCosts, saleOptions, saleReadiness } from './model';
import { tagPath, labelFile } from './printing';
import { parseEquipQRTarget } from '@/utils/qr';

const lot: Lot = {
  id: '70000000-0000-0000-0000-000000000006',
  tag: 'C2-1',
  container: 'C2',
  bin: 'A-01',
  item: 'filter',
  version: 2,
  data: {
    condition: 'sealed',
    sku: 'CAT-1R-0749',
    photos: 'secret',
    supplier: 'private',
    name: 'Oil filter',
    dimensions: '4 x 3 in',
    weight: '1 lb',
  },
  qty: 24,
  expected: 25,
  unit: 'ea',
  counted_by: 'user',
  counted_at: '2026-12-30',
  label: 'verified',
  copies: 1,
  positions: { 'B-02': 2 },
  approved_at: null,
  approved_by: null,
  sale_status: 'none',
};
const plan = {
  keep: '2',
  planned: '3',
  spares: '1',
  sell: '12',
  scrap: '2',
  replacement: '18.40',
  price: '100',
  shipping: '10.25',
  fees: '8',
  labour: '3.5',
  packing: '2.25',
  variance: 'true',
  test: 'Pass',
  fit: '320',
  fitConfirmed: 'true',
  workOrder: 'linked',
  reason: 'Keep for service',
  comparison: 'Sold',
  asof: '2026-12-30',
};

describe('receipt and identification', () => {
  it('preserves raw markings and quoted values on CSV and clipboard input', () => {
    expect(parseSheet('sku,name\n0012,"Filter, engine"').rows).toEqual([['0012', 'Filter, engine']]);
    expect(parseSheet('name\tsku\nFuel\t0007').rows).toEqual([['Fuel', '0007']]);
    expect(parseSheet('a,b\n1,"unterminated').error).toBeTruthy();
  });
  it('keeps provisional lot identity and does not merge punctuation variants', () => {
    const f: Record<string, string> = {
      ...blankLine('C1', 'A-01'),
      quantity: '2',
      pack: '12',
      sku: '001-22',
    };
    expect(receipt(f)).toMatchObject({ id: f.id, item: null, qty: 24, unit: 'ea', data: { sku: '001-22' } });
    expect(normalized(f.sku)).toBe('00122');
    expect(includesLot(lot, '1r0749')).toBe(true);
    expect(includesLot(lot, 'B-02')).toBe(true);
    expect(receipt({ ...f, serial: '0001', quantity: '0' }).qty).toBe(0);
    expect(receipt({ ...f, serial: '0001', quantity: '1', pack: '1' }).qty).toBe(1);
    expect(() => receipt({ ...f, serial: 'serial' })).toThrow(/individually/);
  });
  it('records measured stock in whole base units and preserves a blank count', () => {
    expect(count('0.25', '1', 'feet')).toBe(3);
    expect(count('1.234', '1', 'metres')).toBe(1234);
    expect(count('0.5', '1', 'litres')).toBe(500);
    expect(count('', '', 'each')).toBeNull();
    expect(count('0', '', 'each')).toBe(0);
    expect(variance({ ...lot, qty: null })).toBe('Uncounted');
    expect(variance(lot)).toBe('Short 1');
  });
  it.each([
    ['-1', '1'],
    ['0.5', '1'],
    ['3', '0'],
    ['2147483648', '1'],
    ['NaN', '1'],
  ])('rejects invalid count %s with pack %s', (n, p) => {
    expect(() => count(n, p, 'each')).toThrow();
  });
  it('reads a persisted numeric decision without losing decimals', () => {
    const data = snapshot.parse({
      jobs: [],
      bins: [],
      devices: [],
      events: [],
      manager: true,
      lots: [{ ...lot, decision: { price: 18.4 } }],
    });
    expect(data.lots[0].decision?.price).toBe('18.4');
  });
});

describe('allocation, review and the owner report', () => {
  it('reconciles units once and computes net for the sale lot', () => {
    expect(validation(lot, plan)).toBe('');
    expect(allocation(lot, plan)).toMatchObject({ keep: 6, sell: 12, hold: 4, scrap: 2, net: 76 });
    expect(validation(lot, { ...plan, sell: '17' })).toMatch(/no more/);
    expect(validation(lot, { ...plan, variance: '' })).toMatch(/variance/);
    expect(validation({ ...lot, data: { condition: 'untested' } }, plan)).toMatch(/inspect/);
    expect(validation({ ...lot, label: 'void' }, plan)).toMatch(/verify/);
    expect(validation({ ...lot, balance_version: 'new' }, plan)).toMatch(/movements/);
  });
  it('requires explicit costs, a job and fit confirmation, and ranks better sale options', () => {
    const d = { ...plan, comparisonLocal: '94', comparisonBundle: '70' };
    expect(saleOptions(lot, d).map((o) => o.net)).toEqual([94, 76, 70]);
    expect(completeCosts({ ...plan, fees: '0' })).toBe(true);
    expect(validation(lot, { ...plan, shipping: '' })).toMatch(/confirmed no cost/);
    expect(validation(lot, { ...plan, workOrder: '' })).toMatch(/open work order/);
    expect(validation(lot, { ...plan, fitConfirmed: '' })).toMatch(/Confirm fit/);
    expect(saleReadiness({ ...lot, data: {}, decision: plan }, 0)).toEqual([
      'enter a brand or confirm unbranded',
      'enter an MPN or explain why it does not apply',
      'select a product photo',
      'add dimensions',
      'add weight',
    ]);
    const incomplete = { ...lot, decision: { ...plan, shipping: '' } };
    expect(summarize([incomplete])).toMatchObject({ unknownNet: 1, net: 0 });
  });
  it('flags negative amounts, projected losses and missing comparables', () => {
    expect(validation(lot, { ...plan, fees: '-1' })).toMatch(/nonnegative/);
    expect(validation(lot, { ...plan, price: '1' })).toMatch(/loss/);
    expect(validation(lot, { ...plan, comparison: '' })).toMatch(/comparable/);
  });
  it('includes finality, readable reviewers, sync status and the best alternative in both owner downloads', () => {
    const ready = {
      ...lot,
      decision: { ...plan, comparisonLocal: '94' },
      approved_at: '2026-12-31',
      approved_by: 'user',
      sale_status: 'reserved',
    };
    const snapshotData = snapshot.parse({
      manager: true,
      asOf: '2026-12-31T07:00:00Z',
      jobs: [],
      people: { user: 'Alex' },
      devices: ['phone'],
      bins: [],
      events: [],
      lots: [ready],
    });
    const job = { id: 'job', title: 'Receipts', containers: ['C1', 'C2'], counters: [], closed: ['C1'] };
    const partial = closeout(job, snapshotData, true);
    const csv = ownerCsv('Receipts', [ready], '2026-12-31', partial);
    expect(csv).toContain('Preliminary');
    expect(csv).toContain('Alex');
    expect(csv).toContain('Local pickup 94.00');
    expect(csv).not.toContain('secret');
    expect(decisionSummary(job.title, [ready], partial)).toContain('Preliminary');
    const final = closeout({ ...job, closed: ['C1', 'C2'] }, { ...snapshotData, devices: [] }, true);
    expect(decisionSummary(job.title, [ready], final)).toContain('Final');
  });
  it('preserves identity when two rows swap and one tag changes', () => {
    const before = [
      ['C1', 'UNSENT'],
      ['C1', 'TWO'],
    ];
    expect(
      reconcileIds(
        before,
        [
          ['C1', 'TWO'],
          ['C1', 'FIXED'],
        ],
        ['a', 'b'],
        1
      )
    ).toEqual(['b', 'a']);
    const inserted = reconcileIds(before, [['C1', 'NEW'], ...before], ['a', 'b'], 1);
    expect(inserted.slice(1)).toEqual(['a', 'b']);
    expect(inserted.slice(1)).not.toContain(inserted[0]);
  });
  it('reports stock still on shelf and sale proceeds after a partial return', () => {
    const shipped = {
      ...lot,
      decision: { keep: '6', sell: '12' },
      qty: 18,
      approved_at: 'today',
      sale_status: 'shipped',
      positions: { B2: 4 },
      available: 3,
      proceeds: 82.12,
      returns: [
        { receipt: 'R1', at: 'today', qty: 1, refund: 7, cost: 1.25, bin: 'A1', inspection: 'dented' },
      ],
    };
    const totals = summarize([shipped]);
    expect(totals.balances.get(shipped.unit)).toMatchObject({
      available: 3,
      issued: 2,
      forSale: 0,
      sell: 12,
      shipped: 11,
      returned: 1,
    });
    expect(totals.actual).toBe(73.87);
    const saleCsv = ownerCsv('Sale', [shipped], 'today');
    expect(saleCsv).toContain('/dashboard/inventory/receiving?job=R1&view=Decisions&lot=R1');
    const named = {
      ...shipped,
      returns: [{ ...shipped.returns[0], title: 'Return intake', tag: 'RETURN-1' }],
    };
    expect(ownerCsv('Sale', [named], 'today')).toContain('Return intake / RETURN-1');
    const child = { ...lot, returnOf: { job: 'J1', lot: 'L1', title: 'Shipment 21', tag: 'V208' } };
    const childCsv = ownerCsv('Return intake', [child], 'today');
    expect(childCsv).toContain('Shipment 21');
    expect(childCsv).toContain('/dashboard/inventory/receiving?job=J1&view=Decisions&lot=L1');
    expect(usablePhoto(1, 1)).toBe(false);
    expect(usablePhoto(640, 480)).toBe(true);
    expect(usablePhoto(240, 500)).toBe(true);
  });

  it('keeps unsold, sold, returned, and unapproved stock distinct by unit', () => {
    const ready = { ...lot, decision: plan, approved_at: '2026-12-31', sale_status: 'reserved' };
    const totals = summarize([
      ready,
      { ...ready, proceeds: 75.1, sale_status: 'sold' },
      { ...ready, sale_status: 'returned' },
      { ...lot, unit: 'mm' },
    ]);
    expect(totals.net).toBe(76);
    expect(totals.actual).toBe(75.1);
    expect(totals.open).toBe(1);
    expect(totals.balances.get('mm')).toMatchObject({ counted: 24, hold: 24, sell: 0 });
    expect(totals.balances.get('ea')).toMatchObject({ counted: 72, sell: 24, keep: 18, hold: 24, scrap: 6 });
    const csv = ownerCsv('Receipt', [ready], '2026-12-31');
    expect(csv).toContain('76.00');
    expect(csv).toContain('110.40');
    expect(csv).not.toContain('secret');
  });
});

it('separates public listing content, reviewed photos and private picking instructions', () => {
  const sold = {
    ...lot,
    sale_status: 'reserved',
    decision: { ...plan, listingBrand: 'FilterCo', listingMpn: 'F10', floor: '60' },
    approved_at: '2026-12-31',
  };
  expect(() => sellerArchive(sold, [])).toThrow(/photo/);
  expect(() => sellerArchive({ ...sold, data: { ...sold.data, weight: '' } }, [new Uint8Array([1])])).toThrow(
    /weight/
  );
  const files = unzipSync(sellerArchive(sold, [new Uint8Array([42])]));
  expect(files['public/photo-1.jpg']).toEqual(new Uint8Array([42]));
  expect(strFromU8(files['internal/do-not-publish.csv'])).toContain('A-01');
  const csv = strFromU8(files['public/listing-draft.csv']);
  expect(csv).toContain('Oil filter');
  expect(csv).not.toMatch(/A-01|secret|private|Keep for service|18\.40/);
  expect(() => sellerArchive({ ...sold, sale_status: 'cancelled' }, [])).toThrow(/active/);
});

it('requires buyer identity, keeps exceptions private and closes exports at shipment', () => {
  const sale = { ...lot, sale_status: 'reserved', approved_at: '2026-12-31', decision: plan };
  expect(missingPacket(sale)).toHaveLength(3);
  expect(missingPacket(sale)).toContain('select a product photo');
  expect(() => listingCsv(sale)).toThrow(/brand/);
  const checked = {
    ...sale,
    decision: { ...plan, checkedPhoto: 'secret', unbranded: 'true', noMpnReason: 'internal review' },
  };
  expect(missingPacket(checked)).toEqual([]);
  expect(listingCsv(checked)).toContain('Unbranded');
  expect(listingCsv(checked)).toContain('Does not apply');
  expect(listingCsv(checked)).not.toContain('internal review');
  for (const sale_status of ['sold', 'picked', 'shipped', 'returned', 'cancelled']) {
    expect(() => sellerArchive({ ...checked, sale_status }, [new Uint8Array([1])])).toThrow(/active/);
    expect(() => listingCsv({ ...checked, sale_status })).toThrow(/active/);
  }
});

it('replaces a single piece without changing its position or reusing a QR number', () => {
  const large = {
    ...lot,
    copies: 1001,
    stickers: Array.from({ length: 1001 }, (_, i) => ({
      copy: i + 1,
      qty: 1,
      bin: 'A-01',
      purpose: 'HOLD',
      state: 'printed',
      mode: 'piece',
      needed: 1001,
    })),
  };
  const tags = replacementTags('j', large, 517, 517);
  expect(tags).toHaveLength(1);
  expect(tags[0].url).toContain('copy=1002');
  expect(tags[0].lines).toContain('Piece 517 of 1001 / 1 ea');
  expect(() => replacementTags('j', large, 1, 1001)).toThrow();
  expect(() => replacementTags('j', large, 1002, 1002)).toThrow();
});

it('refuses to issue a label when a critical identifier cannot fit', async () => {
  await expect(
    labelFile([{ copies: 1, url: 'https://example.test', lines: ['Original', 'X'.repeat(900)] }], false)
  ).rejects.toThrow(/too long/);
});

describe('label printing', () => {
  it('uses sequential, unique QR codes and per-pack units, including after reprints', () => {
    const l = { ...lot, qty: 12, copies: 5, data: { ...lot.data, quantity: '2', pack: '6' } };
    const tags = printTags('job', l, 'pack', prepareLabels(l, 'pack', 1));
    expect(tags[0].lines).toContain('Pack 1 of 2 / 6 ea');
    expect(tags[1].lines).toContain('Pack 2 of 2 / 6 ea');
    expect(tags[0].url).toContain('copy=6');
    expect(tags[1].url).toContain('copy=7');
    const split = {
      ...l,
      destinations: [
        { purpose: 'SHOP', qty: 4, bin: 'A' },
        { purpose: 'SALE', qty: 8, bin: 'B' },
      ],
    };
    expect(prepareLabels(split, 'pack', 1).issue).toMatch(/Split pack/);
    expect(prepareLabels(split, 'piece', 1).count).toBe(12);
    expect(prepareLabels(split, 'lot', 1).count).toBe(2);
    expect(prepareLabels({ ...lot, unit: 'in' }, 'piece', 1).issue).toMatch(/Measured/);
  });
  it('routes canonical receipt and bin codes, and rejects incomplete labels', () => {
    const job = '70000000-0000-0000-0000-000000000004';
    const path = tagPath(job, lot.id, 3);
    const base = 'https://preview.equipqr.app';
    expect(parseEquipQRTarget(base + path)).toEqual({ ok: true, kind: 'receiving', path });
    expect(parseEquipQRTarget(base + path.split('&copy')[0]).ok).toBe(false);
    expect(
      parseEquipQRTarget(base + '/dashboard/inventory/receiving?job=' + job + '&bin=A-01')
    ).toMatchObject({ kind: 'receiving' });
  });
  it('rejects an empty batch and limits a single print run', async () => {
    await expect(labelFile([], true)).rejects.toThrow(/labels/);
    await expect(labelFile([{ url: 'x', lines: [], copies: 1001 }], false)).rejects.toThrow(/labels/);
  });
});

it('keeps verified stickers at unchanged destinations after a move', () => {
  const moved = {
    ...lot,
    label: 'pending',
    copies: 4,
    destinations: [
      { purpose: 'SHOP', bin: 'A', qty: 1 },
      { purpose: 'HOLD', bin: 'B', qty: 2 },
    ],
    stickers: [{ purpose: 'HOLD', bin: 'B', qty: 2, copy: 2, state: 'verified' }],
  };
  const labels = prepareLabels(moved, 'lot', 1);
  expect(labels.count).toBe(1);
  expect(printTags('job', moved, 'lot', labels)[0].url).toContain('copy=5');
});

describe('warehouse closeout', () => {
  it('splits print batches at either limit without splitting an individual lot', () => {
    const plans = Array.from({ length: 208 }, () => ({ plan: { count: 6 } }));
    const pages = printBatches(plans);
    expect(pages.map((p) => p.length)).toEqual([166, 42]);
    expect(pages.flat()).toEqual(plans);
    expect(
      printBatches(Array.from({ length: 501 }, () => ({ plan: { count: 1 } }))).map((p) => p.length)
    ).toEqual([250, 250, 1]);
  });
  it('shows a pending sale without inflating approved proceeds', () => {
    const pending = {
      ...lot,
      proposal: { ...plan, channel: 'eBay', comparisonLocal: '94', comparison: 'Sold sample' },
    };
    expect(proposal(pending)).toMatchObject({ net: '76.00', best: 'Local pickup 94.00' });
    expect(summarize([pending]).net).toBe(0);
    expect(ownerCsv('Test', [pending], '2026-12-31')).toContain('Local pickup 94.00');
    expect(missingPacket({ ...pending, sale_status: 'reserved', decision: plan, data: {} })).toContain(
      'add weight'
    );
  });
  it('distinguishes missing prices from free parts and prices repeated lots once', () => {
    const a = { ...lot, decision: { keep: '4' }, approved_at: 'today' };
    const b = { ...a, tag: 'T2', id: 'other' };
    const data = snapshot.parse({ manager: true, jobs: [], bins: [], devices: [], events: [], lots: [a, b] });
    const status = closeout(
      { id: 'id', title: 'title', closed: [], containers: ['C1'], counters: [] },
      data,
      true
    );
    expect(decisionSummary('Test', [a, b], status)).toContain('Unknown');
    expect(quotePlan([a, b], [['cat1r0749', '12.50']], 'sku')).toMatchObject({ amount: 100, errors: [] });
    expect(
      quotePlan(
        [a, b],
        [
          ['T2', '1'],
          ['T2', '2'],
        ],
        'tag'
      ).errors
    ).toHaveLength(1);
    expect(quotePlan([a], [['C2-1', '-1']], 'tag').errors).toHaveLength(1);
    expect(summarize([{ ...a, decision: { keep: '4', replacement: '0' } }])).toMatchObject({
      priced: 1,
      unknownCost: 0,
      avoided: 0,
    });
  });
});

describe('Stock controls', () => {
  const job = { id: 'one', containers: ['C1', 'C2'], title: 'First', counters: [], closed: ['C1', 'C2'] };
  const data = snapshot.parse({
    manager: true,
    asOf: 'now',
    bins: [],
    jobs: [job],
    lots: [],
    devices: [],
    events: [],
    sheets: [
      {
        actor: 'user',
        name: 'Alex',
        revision: 'rev',
        remaining: 1,
        rows: [
          { row: 2, state: 'pending', tag: 'V206', source: 'C1', reason: 'Choose match' },
          { row: 3, state: 'skipped', tag: 'V003', source: 'C2', reason: 'No packing slip' },
        ],
      },
    ],
    priorLots: [
      {
        id: 'a',
        job: 'other',
        tag: 'A-001',
        title: 'Other',
        restricted: true,
        keys: ['00123'],
        delivery: 'SLIP-1',
        claimed: 'yesterday',
      },
    ],
  });
  it('checks physical marks even when tags differ and preserves leading zeros', () => {
    expect(conflictingLot(data, { tag: 'A001' })).toBeDefined();
    expect(conflictingLot(data, { tag: 'B', barcode: '00-123' })).toBeDefined();
    expect(conflictingLot(data, { tag: 'B', barcode: '123' })).toBeUndefined();
    expect(conflictingLot(data, { tag: 'A001', delivery: 'slip1' })).toBeDefined();
    expect(conflictingLot(data, { tag: 'A001', delivery: 'SLIP-2' })).toBeUndefined();
  });
  it('requires independently recorded maker and direct number', () => {
    const part = { ...lot, data: { manufacturer: 'Bobcat' } };
    const d = { identityManufacturer: 'Bobcat', identityEvidence: 'HF-BOB-S770' };
    expect(verifiedIdentity(part, d, true)).toBe(true);
    expect(verifiedIdentity(part, d, false)).toBe(false);
    for (const maker of ['', 'unknown', 'N/A', 'CAT'])
      expect(verifiedIdentity(part, { ...d, identityManufacturer: maker }, true)).toBe(false);
  });
  it('retains unposted exceptions outside physical counts and honours the container filter', () => {
    const status = closeout(job, data, true);
    expect(status.status).toBe('Preliminary');
    for (const csv of [
      sourceCsv(job.title, status),
      ownerCsv(job.title, [], 'today', status),
      decisionSummary(job.title, [], status),
    ]) {
      for (const field of ['Alex', 'V206', 'V003', 'No packing slip', 'Choose match'])
        expect(csv).toContain(field);
    }
    expect(sourceCsv(job.title, closeout(job, data, true, 'C1'))).not.toContain('V003');
  });
  it('exports the original counter and keeps superseded lines out of active counts', () => {
    const transferred = snapshot.parse({
      ...data,
      sheets: [
        {
          ...data.sheets?.[0],
          name: 'Mike',
          handoffAt: 'now',
          handoffReason: 'shift end',
          rows: [
            {
              origin: 'Marcus',
              state: 'superseded',
              source: 'C1',
              row: 2,
              tag: 'OLD',
              reason: 'Sheet replaced',
            },
            { origin: 'Marcus', state: 'pending', source: 'C2', row: 3, tag: 'LEFT', reason: 'Recount' },
            { state: 'skipped', source: 'C1', row: 4, tag: 'OLD2', reason: 'Sheet replaced · Choose match' },
            { state: 'skipped', source: 'C2', row: 5, tag: 'BAD', reason: 'Not delivered' },
          ],
        },
      ],
    });
    const status = closeout(job, transferred, true);
    expect(status.activeRows.map((r) => r.tag)).toEqual(['LEFT', 'BAD']);
    const src = sourceCsv(job.title, status);
    for (const value of ['Marcus', 'Mike', 'OLD', 'superseded', 'shift end', 'Not delivered'])
      expect(src).toContain(value);
    const summary = decisionSummary(job.title, [], status);
    expect(summary).toContain('Manifest superseded');
    expect(summary).not.toContain('OLD2');
  });
  it('prints a large lot in bounded ranges and resumes at the next unique sticker', () => {
    const large = { ...lot, qty: 1001, copies: 4, label: 'pending' };
    const first = prepareLabels(large, 'piece', 1);
    const runs = printRanges({ l: large, plan: first });
    expect(runs.map((r) => r.plan.count)).toEqual([1000, 1]);
    const end = printTags('j', runs[1].l, 'piece', runs[1].plan);
    expect(end[0].url).toContain('copy=1005');
    expect(end[0].lines).toContain('Piece 1001 of 1001 / 1 ea');
    const next = {
      ...large,
      copies: 1004,
      stickers: Array.from({ length: 1000 }, (_, i) => ({
        copy: i + 5,
        purpose: 'HOLD',
        bin: large.bin,
        qty: 1,
        state: 'printed',
        mode: 'piece',
        needed: 1001,
      })),
    };
    expect(prepareLabels(next, 'lot', 1).issue).toContain('Resume');
    expect(printTags('j', next, 'piece', prepareLabels(next, 'piece', 1))).toEqual(end);
  });
});
