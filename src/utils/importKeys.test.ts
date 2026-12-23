import { expect, it } from 'vitest';
import { uniqueImportKeys } from '../../supabase/functions/_shared/import-keys';

it('requires a bounded list of distinct column names before making row objects', () => {
  expect(uniqueImportKeys(['Serial #', 'Date', '型式'])).toBe(true);
  for (const keys of [['Ｓerial', 'serial'], ['Last_Maintenance', 'last maintenance'],
    ['constructor'], ['__proto__'], ['Prototype'], [' '], Array.from({length: 129}, (_, i) => String(i))]) {
    expect(uniqueImportKeys(keys)).toBe(false);
  }
});
