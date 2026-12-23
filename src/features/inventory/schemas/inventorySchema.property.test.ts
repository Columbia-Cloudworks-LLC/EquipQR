import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { inventoryItemFormSchema } from '@/features/inventory/schemas/inventorySchema';
import { check } from '@vitest-harness/properties/check';

const id = fc.uuid({ version: 4 });
const name = fc.string({ minLength: 1, maxLength: 45 });

describe('Parts forms', () => {
  it('permits integer backorders down to the actual parts floor and requires a positive threshold', () =>
    check(fc.record({
      quantity: fc.oneof(fc.constantFrom(-10001, -10000, -1, 0, 0.5, 1), fc.integer({ min: -11000, max: 500 })),
      threshold: fc.constantFrom(-1, 0, 1, 2.5, 20), name,
    }), ({ quantity, threshold, name: part }) => {
      const data = { name: part, quantity_on_hand: quantity, low_stock_threshold: threshold };
      expect(inventoryItemFormSchema.safeParse(data).success).toBe(
        Number.isInteger(quantity) && quantity >= -10000 && Number.isInteger(threshold) && threshold >= 1,
      );
    }));

  it('requires the correct alternate group field for each parts mode', () =>
    check(fc.tuple(id, name, fc.constantFrom('none', 'new', 'existing')), ([group, part, mode]) => {
      const row = { name: part, quantity_on_hand: 1, alternateGroupMode: mode };
      expect(inventoryItemFormSchema.safeParse(row).success).toBe(mode === 'none');
      const withId = { ...row, alternateGroupId: group, newAlternateGroupName: '   ' };
      expect(inventoryItemFormSchema.safeParse(withId).success).toBe(mode !== 'new');
      const withName = { ...row, newAlternateGroupName: 'Set ' + part };
      expect(inventoryItemFormSchema.safeParse(withName).success).toBe(mode !== 'existing');
    }));
});
