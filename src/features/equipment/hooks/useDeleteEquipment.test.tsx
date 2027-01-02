import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { useDeleteEquipment } from './useDeleteEquipment';

vi.mock('@/features/equipment/services/deleteEquipmentService', () => ({ deleteEquipmentCascade: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

it('invalidates affected dashboard queries only for the organization of the deleted machine', async () => {
  const client = new QueryClient();
  const keys = ['team-based-dashboard-stats', 'team-based-equipment', 'team-based-recent-work-orders', 'team-fleet-efficiency'];
  for (const key of keys) {
    client.setQueryData([key, 'shop'], {});
    client.setQueryData([key, 'other'], {});
  }
  const { result } = renderHook(useDeleteEquipment, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  await act(async () => { await result.current.mutateAsync({ equipmentId: 'machine', orgId: 'shop' }); });
  for (const key of keys) {
    expect(client.getQueryState([key, 'shop'])?.isInvalidated).toBe(true);
    expect(client.getQueryState([key, 'other'])?.isInvalidated).toBe(false);
  }
});
