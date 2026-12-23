import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { check } from '@vitest-harness/properties/check';
import { equipmentFormSchema } from '@/features/equipment/types/equipment';
import { inventoryItemFormSchema } from '@/features/inventory/schemas/inventorySchema';
import { workOrderFormSchema } from '@/features/work-orders/schemas/workOrderSchema';
import { buildWorkOrderUpdatePayload } from '@/features/work-orders/utils/workOrderUpdatePayload';
import { decodeOfflineQueue } from './offlineQueueDecoder';
import { normalizeOfflineFieldValue } from './offlineQueueWorkOrderUpdate';

function accepted(type: string, payload: object) {
  const entry = { id: 'op', userId: 'user', organizationId: 'org', timestamp: 1, status: 'pending',
    maxRetries: 3, retryCount: 0, payloadSizeBytes: 1, type, payload };
  const result = decodeOfflineQueue(JSON.stringify([entry]), 'user', 'org', 51200, 2097152);
  expect(result.items.length + result.quarantined.length).toBe(1);
  return result.items.length === 1;
}

it('keeps equipment meters, estimates and parts limits consistent across writes', () =>
  check(fc.constantFrom(-10001, -10000, -1, 0, 0.5, 2.5, 9999, 10000, 10001), value => {
    const data = { working_hours: value };
    const meter = equipmentFormSchema.partial().safeParse(data).success;
    expect(accepted('equipment_update', { equipmentId: 'eq', data })).toBe(meter);
    expect(accepted('equipment_create_full', { name: 'Lift', ...data })).toBe(meter);
    const order = { title: 'Service', equipmentId: 'eq', priority: 'medium', estimatedHours: value };
    const valid = workOrderFormSchema.safeParse(order).success;
    expect(accepted('work_order_create', order)).toBe(valid);
    expect(accepted('work_order_update', { workOrderId: 'wo', data: { estimatedHours: value } })).toBe(valid);
    if (valid) {
      expect(buildWorkOrderUpdatePayload({ estimatedHours: value }).estimated_hours).toBe(value);
      expect(normalizeOfflineFieldValue('estimatedHours', value)).toBe(value);
    }
    const formData = { name: 'Bolt', quantity_on_hand: value };
    const part = inventoryItemFormSchema.safeParse(formData).success;
    for (const type of ['inventory_create', 'inventory_update']) {
      expect(accepted(type, { itemId: 'p', formData })).toBe(part);
      expect(accepted(type, { itemId: 'p', formData: { ...formData, alternateGroupMode: 'existing' } })).toBe(false);
    }
  }));

it('retains local equipment references until replay and rejects arbitrary part references', () => {
  const linked = (id: string) => accepted('inventory_update', {
    itemId: 'p', formData: { compatibleEquipmentIds: [id] },
  });
  expect(linked('offline-equip-new-1')).toBe(true);
  expect(linked('not-an-equipment-reference')).toBe(false);
});
