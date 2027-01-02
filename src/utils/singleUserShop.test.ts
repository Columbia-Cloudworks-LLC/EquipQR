import { describe, expect, it } from 'vitest';
import { isSingleUserShop } from './singleUserShop';

describe('single-user shop defaults', () => {
  const owner = { userRole: 'owner', userStatus: 'active', memberCount: 1 } as const;

  it('applies only to the active owner of a one-member shop', () => {
    expect(isSingleUserShop(owner)).toBe(true);
    expect(isSingleUserShop(null)).toBe(false);
    expect(isSingleUserShop(undefined)).toBe(false);
    expect(isSingleUserShop({ ...owner, memberCount: 0 })).toBe(false);
    expect(isSingleUserShop({ ...owner, memberCount: 2 })).toBe(false);
    expect(isSingleUserShop({ ...owner, userRole: 'admin' })).toBe(false);
    expect(isSingleUserShop({ ...owner, userRole: 'member' })).toBe(false);
    expect(isSingleUserShop({ ...owner, userStatus: 'inactive' })).toBe(false);
    expect(isSingleUserShop({ ...owner, userStatus: 'pending' })).toBe(false);
    expect(isSingleUserShop({ ...owner, isSupportAccess: true })).toBe(false);
  });
});
