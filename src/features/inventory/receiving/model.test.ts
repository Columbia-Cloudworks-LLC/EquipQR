import { describe, it, expect } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { sellerArchive } from './seller';
import { parseSheet } from './manifestCsv';
import { ownerCsv } from './ownerCsv';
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
  it('flags negative amounts, projected losses and missing comparables', () => {
    expect(validation(lot, { ...plan, fees: '-1' })).toMatch(/nonnegative/);
    expect(validation(lot, { ...plan, price: '1' })).toMatch(/loss/);
    expect(validation(lot, { ...plan, comparison: '' })).toMatch(/comparable/);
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
  const sold = { ...lot, decision: { ...plan, floor: '60' }, approved_at: '2026-12-31' };
  const files = unzipSync(sellerArchive(sold, [new Uint8Array([42])]));
  expect(files['public/photo-1.jpg']).toEqual(new Uint8Array([42]));
  expect(strFromU8(files['internal/do-not-publish.csv'])).toContain('A-01');
  const csv = strFromU8(files['public/listing-draft.csv']);
  expect(csv).toContain('Oil filter');
  expect(csv).not.toMatch(/A-01|secret|private|Keep for service|18\.40/);
  expect(() => sellerArchive({ ...sold, sale_status: 'cancelled' }, [])).toThrow(/active/);
});

describe('label printing', () => {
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
