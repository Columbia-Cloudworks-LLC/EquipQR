import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useQRRedirectWithOrgSwitch } from './useQRRedirectWithOrgSwitch';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null, isLoading: false }) }));
vi.mock('@/hooks/useSession', () => ({ useSession: () => ({}) }));

const id = '00000000-0000-4000-8000-000000000001';

describe('Signed-out QR scans', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  it.each([
    [{ inventoryItemId: id }, '/qr/inventory/' + id],
    [{ workOrderId: id }, '/qr/work-order/' + id],
  ] as const)('returns through the organization check for %s', (props, path) => {
    const { result } = renderHook(() => useQRRedirectWithOrgSwitch(props));
    expect(result.current.state.targetPath).toBe('/auth');
    expect(sessionStorage.getItem('pendingRedirect')).toBe(path);
  });

  it('uses the original scan as next when session storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { result } = renderHook(() => useQRRedirectWithOrgSwitch({ inventoryItemId: id }));
    expect(result.current.state.targetPath).toBe('/auth?next=' + encodeURIComponent('/qr/inventory/' + id));
  });
});
