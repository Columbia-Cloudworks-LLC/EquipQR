import React, { type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { OfflineQueueStatusItem } from '@/services/offlineQueueService';
import { useEquipmentWorkOrders } from './useEquipment';

const item: OfflineQueueStatusItem = {
  id: 'queued', organizationId: 'shop', userId: 'manager',
  type: 'work_order_status', status: 'pending', timestamp: Date.now(),
  retryCount: 0, maxRetries: 5, payloadSizeBytes: 0,
  payload: { workOrderId: 'order', newStatus: 'assigned', assigneeId: 'tech', serverUpdatedAt: 'revision' },
};

vi.mock('@/contexts/OfflineQueueContext', () => ({
  useOfflineQueueOptional: () => ({ queuedItems: [item] }),
}));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'shop' } }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'manager' } }) }));

it.each([
  ['shop', 'order', 'dozer', 'Tom Technician'],
  ['other', 'order', 'dozer', undefined],
  ['shop', 'another-order', 'dozer', undefined],
  ['shop', 'order', 'another-machine', undefined],
])('uses only the open picker for %s/%s/%s before the offline download finishes', (org, order, machine, name) => {
  const client = new QueryClient();
  const key = ['equipment-work-orders', 'shop', 'dozer'];
  const original = {
    id: 'order', organization_id: 'shop', equipment_id: 'dozer', updated_at: 'revision',
    status: 'submitted', assignee_id: null, assigneeName: undefined,
  };
  client.setQueryData(key, [original]);
  client.setQueryData(['workOrderContextualAssignment', org, order, machine], {
    assignees: [{ id: 'tech', name: 'Tom Technician' }],
  });
  const { result } = renderHook(() => useEquipmentWorkOrders('shop', 'dozer'), {
    wrapper: ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  expect(result.current.data?.[0]).toMatchObject({
    status: 'assigned', assignee_id: 'tech', assigneeName: name, updated_at: 'revision',
  });
  expect(client.getQueryData(key)).toEqual([original]);
  expect(original.status).toBe('submitted');
});
