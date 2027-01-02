import { describe, expect, it } from 'vitest';
import type { PartialInventoryItem } from '../types/inventory';
import { inventorySearch, searchMatch, matchNumber } from './inventorySearch';

const item: PartialInventoryItem = {
  id: 'filter',
  organization_id: 'fleet',
  name: 'Filter',
  sku: 'WIX-222',
  external_id: null,
  description: null,
  location: 'A-02',
  quantity_on_hand: 2,
  low_stock_threshold: 0,
  default_unit_cost: null,
  image_url: null,
  part_identifiers: [{ norm_value: '0123-45' }],
  crossReferences: [
    { number: 'cat1r0749', group: 'Loader', verified: true },
    { number: 'gn999', group: 'Test fit', verified: false },
  ],
};

describe('part selection by number', () => {
  it('finds a partial cross-reference but requires the full request for substitution', () => {
    expect(inventorySearch('CAT-1R')(item)).toBe(true);
    expect(searchMatch(item, 'CAT1R')).toMatchObject({ partial: true, direct: false });
    expect(searchMatch(item, 'CAT-1R-0749')).toMatchObject({ partial: false, alternate: { verified: true } });
    expect(searchMatch(item, 'GN-999').alternate?.verified).toBe(false);
  });

  it('keeps mixed evidence out of automatic matching, regardless of verification and order', () => {
    for (const number of ['GN-999', 'CAT1R0749']) {
      for (const values of [
        [number, 'WIX222'],
        ['WIX-222', number],
      ]) {
        expect(matchNumber(item, values)).toMatchObject({ direct: false, mixed: true });
      }
    }
    expect(matchNumber(item, ['WIX-222', '012345'])).toMatchObject({ direct: true, mixed: false });
    expect(matchNumber(item, ['12345']).direct).toBe(false);
  });

  it('keeps a direct alias separate from a substitute and permits normal catalog searches', () => {
    expect(searchMatch(item, '012345')).toMatchObject({ direct: true, alternate: undefined });
    expect(searchMatch(item, 'Filter').partial).toBe(false);
    expect(searchMatch(item, 'WIX').partial).toBe(false);
  });
});
