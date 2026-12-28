import { describe, expect, it } from 'vitest';
import { canUse, track } from './model';

const today = '2026-12-28';
const base = {
  version: 1, decision: 'verify' as const, validFrom: null, expiresOn: null, reviewOn: null,
  neededBy: null, archived: false,
};

describe('private document dates and decisions', () => {
  it('distinguishes a missing file, overdue request, pending review and archive', () => {
    const missing = { ...base, decision: null, version: 0 };
    expect(track(missing, today).label).toBe('Missing');
    expect(track({ ...missing, neededBy: '2026-12-27' }, today).label).toBe('Missing · overdue');
    expect(track({ ...base, decision: null }, today).label).toBe('Awaiting review');
    expect(track({ ...missing, archived: true }, today).group).toBe('Archived');
    expect(track(base, today).group).toBe('Current');
  });
  it.each([null, 'revoke', 'reject'] as const)('denies new use after decision %s', decision => {
    expect(canUse({ ...base, decision }, today)).toBe(false);
    expect(track({ ...base, decision }, today).group).toBe('Needs action');
  });
  it('handles inclusive coverage, historical use and a strict review cutoff', () => {
    const doc = { ...base, validFrom: '2026-12-01', expiresOn: today };
    expect(canUse(doc, '2026-11-30')).toBe(false);
    expect(canUse(doc, doc.validFrom)).toBe(true);
    expect(canUse(doc, today)).toBe(true);
    expect(canUse(doc, '2026-12-29')).toBe(false);
    expect(track(doc, '2026-12-29').label).toBe('Expired');
    expect(track(doc, '2026-11-30').label).toBe('Not yet valid');
    expect(track({ ...doc, reviewOn: today }, today).label).toBe('Review due');
    expect(canUse({ ...doc, reviewOn: today }, today)).toBe(false);
  });
  it('shows the first upcoming deadline within 30 days across a year boundary', () => {
    const doc = { ...base, expiresOn: '2027-01-28' };
    expect(track(doc, today).group).toBe('Current');
    expect(track({ ...doc, reviewOn: '2027-01-27' }, today)).toMatchObject({
      group: 'Upcoming', label: 'Review soon', date: '2027-01-27',
    });
  });
});
