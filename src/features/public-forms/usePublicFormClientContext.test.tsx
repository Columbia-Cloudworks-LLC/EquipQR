import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePublicFormGeolocation } from './usePublicFormClientContext';

const { getSession, limit, getCurrentPosition } = vi.hoisted(() => ({
  getSession: vi.fn(),
  limit: vi.fn(),
  getCurrentPosition: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession } } }));
vi.mock('@/features/equipment/services/equipmentQRPermissions', () => ({ userLimitsSensitivePi: limit }));

describe('Optional QR form location', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    getSession.mockResolvedValue({ data: { session: null } });
    getCurrentPosition.mockImplementation(success => success({ coords: { latitude: 30, longitude: -97 } }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('only locates on request and lets an anonymous visitor withdraw', async () => {
    const { result } = renderHook(() => usePublicFormGeolocation(true));
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await act(() => result.current.requestLocation());
    expect(await result.current.locationForSubmit()).toEqual({ lat: 30, lng: -97 });
    act(() => result.current.clearLocation());
    expect(await result.current.locationForSubmit()).toBeNull();
    expect(limit).not.toHaveBeenCalled();
  });

  it('respects an existing restriction and rechecks a later change before sending', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'operator' } } } });
    limit.mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const { result } = renderHook(() => usePublicFormGeolocation(true));
    await act(() => result.current.requestLocation());
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await act(() => result.current.requestLocation());
    expect(result.current.gpsStatus).toBe('granted');
    expect(await result.current.locationForSubmit()).toBeNull();
  });

  it('fails closed and ignores a delayed browser response after cancellation', async () => {
    getSession.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => usePublicFormGeolocation(true));
    await act(() => result.current.requestLocation());
    expect(getCurrentPosition).not.toHaveBeenCalled();
    getCurrentPosition.mockImplementationOnce(() => undefined);
    await act(() => result.current.requestLocation());
    act(() => result.current.clearLocation());
    act(() => getCurrentPosition.mock.calls[0][0]({ coords: { latitude: 30, longitude: -97 } }));
    expect(result.current.gpsStatus).toBe('idle');
    expect(await result.current.locationForSubmit()).toBeNull();
  });
});
