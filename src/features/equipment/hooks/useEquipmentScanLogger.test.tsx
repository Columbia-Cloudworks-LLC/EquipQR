import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Equipment } from '@/features/equipment/services/EquipmentService';
import { useEquipmentScanLogger } from './useEquipmentScanLogger';

const { check, createScan } = vi.hoisted(() => ({ check: vi.fn(), createScan: vi.fn() }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user' } }) }));
vi.mock('@/features/equipment/hooks/useEquipment', () => ({ useCreateScan: () => ({ mutateAsync: createScan }) }));
vi.mock('@/features/equipment/services/equipmentQRPermissions', () => ({ userLimitsSensitivePi: check }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.each(['opt-out', 'unavailable', 'disabled'])('logs no coordinates when privacy is %s', async mode => {
  const getCurrentPosition = vi.fn();
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
  if (mode === 'unavailable') check.mockRejectedValue(new Error('offline'));
  else check.mockResolvedValue(mode === 'opt-out');

  renderHook(() => useEquipmentScanLogger({
    equipmentId: 'machine', organizationId: 'shop', scanLocationCollectionEnabled: mode !== 'disabled',
    equipment: { id: 'machine' } as Equipment, isQRScan: true,
  }));
  await waitFor(() => expect(createScan).toHaveBeenCalledOnce());
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(createScan.mock.calls[0][0]).not.toHaveProperty('location');
});
