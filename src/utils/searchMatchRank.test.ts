import { expect, it } from 'vitest';
import { searchMatchRank } from './searchMatchRank';

it('prioritizes exact equipment names and serials, then prefixes and whole words', () => {
  const rank = (label: string, serial?: string) => searchMatchRank(' CaT ', label, serial);
  expect(rank('CAT')).toBe(0);
  expect(rank('Skid steer', 'CAT')).toBe(0);
  expect(rank('CAT 320')).toBeLessThan(rank('Bobcat'));
  expect(rank('Large CAT 320')).toBeLessThan(rank('Bobcat'));
});

it('preserves server order for wildcard and empty searches', () => {
  expect(searchMatchRank('cat*', 'Bobcat')).toBe(searchMatchRank('cat*', 'CAT'));
  expect(searchMatchRank('', null)).toBe(0);
});
