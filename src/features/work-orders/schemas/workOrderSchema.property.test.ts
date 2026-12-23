import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { workOrderFormSchema } from '@/features/work-orders/schemas/workOrderSchema';
import { check } from '@vitest-harness/properties/check';

const id = fc.uuid({ version: 4 });
const wo = { title: 'Inspect', equipmentId: 'machine-1', priority: 'medium' };

describe('Work order forms', () => {
  it('enforces title, description and hours boundaries and defaults billing to off', () =>
    check(fc.record({
      title: fc.constantFrom(0, 1, 99, 100, 101),
      description: fc.constantFrom(0, 999, 1000, 1001),
      hours: fc.oneof(fc.constantFrom(-1, 0, 10000, 10001), fc.nat({ max: 10000 })),
      equipmentId: id,
    }), ({ title, description, hours, equipmentId }) => {
      const result = workOrderFormSchema.safeParse({
        ...wo, equipmentId, title: 'a'.repeat(title), description: 'b'.repeat(description),
        estimatedHours: hours, assigneeId: '',
      });
      expect(result.success).toBe(
        title >= 1 && title <= 100 && description <= 1000 && hours >= 0 && hours <= 10000,
      );
      if (result.success) {
        expect(result.data.assigneeId).toBeNull();
        expect(result.data.quickBooksSyncReady).toBe(false);
      }
    }));

  it('requires historical completion dates and honors the 24 hour tolerance', async () => {
    const now = Date.UTC(2026, 0, 15, 12);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    try {
      await check(fc.option(fc.constantFrom(-86400000, 0, 86400000, 86400001), { nil: null }), delta => {
        const record = {
          ...wo, status: 'completed', isHistorical: true,
          completedDate: delta === null ? null : new Date(now + delta),
        };
        expect(workOrderFormSchema.safeParse(record).success).toBe(delta !== null && delta <= 86400000);
        expect(workOrderFormSchema.safeParse({ ...record, status: undefined }).success).toBe(false);
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
