import { describe, expect, it } from 'vitest';
import { sectionMatchesPublicReleaseFilter } from './publicReleaseTypes';

describe('Release filters', () => {
  it.each(['removed', 'deprecated', 'miscellaneous'])('keeps %s in All only', id => {
    expect(sectionMatchesPublicReleaseFilter(id, 'features')).toBe(false);
    expect(sectionMatchesPublicReleaseFilter(id, 'all')).toBe(true);
  });
  it.each(['added', 'changed'])('includes %s under Features', id => {
    expect(sectionMatchesPublicReleaseFilter(id, 'features')).toBe(true);
  });
});
