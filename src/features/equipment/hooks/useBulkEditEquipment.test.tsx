import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'test-org', name: 'Test Org' } }),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('@/features/equipment/services/EquipmentService', () => ({
  EquipmentService: {
    batchUpdate: vi.fn(),
  },
}));

import { toast } from 'sonner';
import { EquipmentService } from '@/features/equipment/services/EquipmentService';
import { useBulkEditEquipment } from './useBulkEditEquipment';
import type { EquipmentListRow } from '@/features/equipment/services/EquipmentService';

const mockBatchUpdate = vi.mocked(EquipmentService.batchUpdate);

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

const createWrapper = () => {
  const queryClient = createTestQueryClient();
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return Wrapper;
};

const renderBulkEditHook = (rows: EquipmentListRow[]) =>
  renderHook(() => useBulkEditEquipment(rows), { wrapper: createWrapper() });

const defaultTwoEquipmentRows = () => [mockRow('eq-1'), mockRow('eq-2')];

const renderTwoRowBulkEditHook = () => renderBulkEditHook(defaultTwoEquipmentRows());

const renderCaterpillarManufacturerRow = () =>
  renderBulkEditHook([mockRow('eq-1', { manufacturer: 'Caterpillar' })]);

const setManufacturer = (
  result: ReturnType<typeof renderBulkEditHook>['result'],
  value: string,
) => {
  act(() => {
    result.current.setCellValue('eq-1', 'manufacturer', value);
  });
};

const editTwoRowLocations = (result: ReturnType<typeof renderTwoRowBulkEditHook>['result']) => {
  act(() => {
    result.current.setCellValue('eq-1', 'location', 'Site B');
    result.current.setCellValue('eq-2', 'location', 'Site C');
  });
};

const commitDirtyEdits = async (result: ReturnType<typeof renderTwoRowBulkEditHook>['result']) => {
  await act(async () => {
    await result.current.commit();
  });
};

const mockRow = (id: string, overrides: Partial<EquipmentListRow> = {}): EquipmentListRow => ({
  id,
  name: `Equipment ${id}`,
  status: 'active',
  manufacturer: 'Caterpillar',
  model: '320',
  serial_number: `SN-${id}`,
  service_released_at: null,
  ownership_type: null,
  asset_classification: null,
  equipment_kind: null,
  location: 'Yard A',
  installation_date: '2024-01-01',
  organization_id: 'test-org',
  image_url: null,
  last_maintenance: null,
  custom_attributes: null,
  team_id: null,
  warranty_expiration: null,
  working_hours: 100,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z',
  ...overrides,
});

describe('useBulkEditEquipment', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('dirty state tracking', () => {
    it('starts with an empty dirty map and selection set', () => {
      const { result } = renderTwoRowBulkEditHook();
      expect(result.current.dirtyCount).toBe(0);
      expect(result.current.selectedCount).toBe(0);
      expect(result.current.dirtyRows.size).toBe(0);
      expect(result.current.selectedRowIds.size).toBe(0);
    });

    it('setCellValue records a delta against the initial value', () => {
      const { result } = renderCaterpillarManufacturerRow();

      setManufacturer(result, 'Komatsu');

      expect(result.current.dirtyCount).toBe(1);
      expect(result.current.dirtyRows.get('eq-1')).toEqual({ manufacturer: 'Komatsu' });
    });

    it('reverting to the initial value clears the field from the delta', () => {
      const { result } = renderCaterpillarManufacturerRow();

      setManufacturer(result, 'Komatsu');
      setManufacturer(result, 'Caterpillar');

      expect(result.current.dirtyCount).toBe(0);
      expect(result.current.dirtyRows.has('eq-1')).toBe(false);
    });

    it('setCellValueOnRows applies the same change across many rows', () => {
      const rows = [mockRow('eq-1'), mockRow('eq-2'), mockRow('eq-3')];
      const { result } = renderBulkEditHook(rows);

      act(() => {
        result.current.setCellValueOnRows(['eq-1', 'eq-2', 'eq-3'], 'location', 'Site B');
      });

      expect(result.current.dirtyCount).toBe(3);
      expect(result.current.dirtyRows.get('eq-1')).toEqual({ location: 'Site B' });
      expect(result.current.dirtyRows.get('eq-2')).toEqual({ location: 'Site B' });
      expect(result.current.dirtyRows.get('eq-3')).toEqual({ location: 'Site B' });
    });

    it('clearDirty removes every dirty edit', () => {
      const { result } = renderTwoRowBulkEditHook();

      act(() => {
        result.current.setCellValue('eq-1', 'location', 'Site B');
        result.current.setCellValue('eq-2', 'status', 'maintenance');
      });
      expect(result.current.dirtyCount).toBe(2);

      act(() => {
        result.current.clearDirty();
      });
      expect(result.current.dirtyCount).toBe(0);
    });
  });

  describe('selection', () => {
    it('toggleSelected adds and removes a row from the selection', () => {
      const { result } = renderTwoRowBulkEditHook();

      act(() => {
        result.current.toggleSelected('eq-1');
      });
      expect(result.current.selectedCount).toBe(1);
      expect(result.current.selectedRowIds.has('eq-1')).toBe(true);

      act(() => {
        result.current.toggleSelected('eq-1');
      });
      expect(result.current.selectedCount).toBe(0);
    });

    it('selectAll replaces the selection with the supplied ids', () => {
      const rows = [mockRow('eq-1'), mockRow('eq-2'), mockRow('eq-3')];
      const { result } = renderBulkEditHook(rows);

      act(() => {
        result.current.selectAll(['eq-1', 'eq-3']);
      });
      expect(result.current.selectedCount).toBe(2);
      expect(result.current.selectedRowIds.has('eq-1')).toBe(true);
      expect(result.current.selectedRowIds.has('eq-3')).toBe(true);
      expect(result.current.selectedRowIds.has('eq-2')).toBe(false);
    });

    it('clearSelection empties the selection without affecting dirty state', () => {
      const rows = [mockRow('eq-1')];
      const { result } = renderBulkEditHook(rows);

      act(() => {
        result.current.toggleSelected('eq-1');
        result.current.setCellValue('eq-1', 'location', 'Site B');
      });
      act(() => {
        result.current.clearSelection();
      });
      expect(result.current.selectedCount).toBe(0);
      expect(result.current.dirtyCount).toBe(1);
    });
  });

  describe('commit()', () => {
    it('is a no-op when there are no dirty rows', async () => {
      const rows = [mockRow('eq-1')];
      const { result } = renderBulkEditHook(rows);

      await act(async () => {
        await result.current.commit();
      });

      expect(mockBatchUpdate).not.toHaveBeenCalled();
    });

    it('uses the original row version after a refresh during editing', async () => {
      mockBatchUpdate.mockResolvedValueOnce({
        success: true, error: null, data: { succeeded: [], failed: [{ id: 'eq-1', error: 'Changed' }] },
      });
      const { result, rerender } = renderHook((rows: EquipmentListRow[]) => useBulkEditEquipment(rows), {
        wrapper: createWrapper(), initialProps: defaultTwoEquipmentRows(),
      });
      setManufacturer(result, 'Komatsu');
      rerender([mockRow('eq-1', { updated_at: '2026-12-27T00:00:00Z' })]);
      await commitDirtyEdits(result);
      expect(mockBatchUpdate.mock.calls[0][1][0].version).toBe('2024-01-01T00:00:00Z');
      expect(result.current.dirtyCount).toBe(1);
    });

    it('does not send a draft after the edited row leaves the grid', async () => {
      const { result, rerender } = renderHook((rows: EquipmentListRow[]) => useBulkEditEquipment(rows), {
        wrapper: createWrapper(), initialProps: defaultTwoEquipmentRows(),
      });
      setManufacturer(result, 'Komatsu');
      rerender([mockRow('eq-2')]);
      await commitDirtyEdits(result);
      expect(mockBatchUpdate).not.toHaveBeenCalled();
      await waitFor(() => expect(result.current.failures?.[0]?.id).toBe('eq-1'));
    });

    it('on full success, clears dirty state and fires sonner.success', async () => {
      mockBatchUpdate.mockResolvedValueOnce({
        success: true,
        data: { succeeded: ['eq-1', 'eq-2'], failed: [] },
        error: null,
      });

      const { result } = renderTwoRowBulkEditHook();

      act(() => {
        result.current.setCellValue('eq-1', 'location', 'Site B');
        result.current.setCellValue('eq-2', 'manufacturer', 'Komatsu');
      });

      await act(async () => {
        await result.current.commit();
      });

      expect(mockBatchUpdate).toHaveBeenCalledWith('test-org', [
        { id: 'eq-1', version: '2024-01-01T00:00:00Z', data: { location: 'Site B' } },
        { id: 'eq-2', version: '2024-01-01T00:00:00Z', data: { manufacturer: 'Komatsu' } },
      ]);

      await waitFor(() => {
        expect(toast.success).toHaveBeenCalledWith('Updated 2 equipment');
      });
      expect(result.current.dirtyCount).toBe(0);
    });

    it('on full success, preserves edits made to other rows while the mutation was in flight', async () => {
      // Simulate a slow batchUpdate so we can interleave a cell edit during isPending.
      // Regression: the full-success branch previously did `setDirtyRows(new Map())`,
      // an absolute replacement that silently dropped any concurrent edits because
      // the grid stays interactive (only Save/Discard are disabled) during pending.
      let resolveBatch!: () => void;
      const batchInvoked = new Promise<void>((markInvoked) => {
        mockBatchUpdate.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveBatch = () =>
                resolve({
                  success: true,
                  data: { succeeded: ['eq-1'], failed: [] },
                  error: null,
                });
              markInvoked();
            })
        );
      });

      const { result } = renderTwoRowBulkEditHook();

      act(() => {
        result.current.setCellValue('eq-1', 'location', 'Site B');
      });

      let commitPromise!: Promise<void>;
      act(() => {
        commitPromise = result.current.commit();
        commitPromise.catch(() => {
          // swallow; assertions below cover the success path
        });
      });

      // Wait for the mutation to actually start before injecting the concurrent edit.
      await batchInvoked;

      act(() => {
        result.current.setCellValue('eq-2', 'manufacturer', 'Komatsu');
      });

      await act(async () => {
        resolveBatch();
        await commitPromise;
      });

      await waitFor(() => {
        expect(toast.success).toHaveBeenCalledWith('Updated 1 equipment');
      });
      expect(result.current.dirtyRows.has('eq-1')).toBe(false);
      expect(result.current.dirtyRows.get('eq-2')).toEqual({ manufacturer: 'Komatsu' });
    });

    it('continues same-row edits from the version returned by our own save', async () => {
      const { result } = renderTwoRowBulkEditHook();
      const next = '2026-12-28T00:00:00Z';
      mockBatchUpdate.mockImplementationOnce(async () => {
        result.current.setCellValue('eq-1', 'location', 'Moved');
        return { success: true, data: { succeeded: ['eq-1'], failed: [], versions: { 'eq-1': next } }, error: null };
      });
      setManufacturer(result, 'Komatsu');
      await commitDirtyEdits(result);
      expect(result.current.dirtyRows.get('eq-1')).toEqual({ location: 'Moved' });
      mockBatchUpdate.mockResolvedValueOnce({ success: true, data: { succeeded: ['eq-1'], failed: [] }, error: null });
      await commitDirtyEdits(result);
      expect(mockBatchUpdate.mock.calls[1][1][0].version).toBe(next);
    });

    it('on partial failure, surfaces sonner.warning and keeps failed rows dirty', async () => {
      mockBatchUpdate.mockResolvedValueOnce({
        success: true,
        data: {
          succeeded: ['eq-1'],
          failed: [{ id: 'eq-2', error: 'permission denied' }],
        },
        error: null,
      });

      const { result } = renderTwoRowBulkEditHook();

      editTwoRowLocations(result);
      await commitDirtyEdits(result);

      await waitFor(() => {
        expect(toast.warning).toHaveBeenCalledWith('Updated 1 of 2; 1 failed');
      });
      // Successful row clears; failed row stays dirty so the user can retry.
      expect(result.current.dirtyRows.has('eq-1')).toBe(false);
      expect(result.current.dirtyRows.has('eq-2')).toBe(true);
    });

    it('on full failure, surfaces sonner.error and preserves dirty state', async () => {
      mockBatchUpdate.mockResolvedValueOnce({
        success: true,
        data: {
          succeeded: [],
          failed: [
            { id: 'eq-1', error: 'database unavailable' },
            { id: 'eq-2', error: 'database unavailable' },
          ],
        },
        error: null,
      });

      const { result } = renderTwoRowBulkEditHook();

      editTwoRowLocations(result);
      await commitDirtyEdits(result);

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith('Failed to update 2 of 2 equipment');
      });
      expect(result.current.dirtyCount).toBe(2);
    });

    it('rejects rows that fail zod partial validation without calling the service for them', async () => {
      mockBatchUpdate.mockResolvedValueOnce({
        success: true,
        data: { succeeded: ['eq-1'], failed: [] },
        error: null,
      });

      const { result } = renderTwoRowBulkEditHook();

      act(() => {
        result.current.setCellValue('eq-1', 'location', 'Site B');
        // Empty manufacturer fails the schema's `.min(1)` constraint.
        result.current.setCellValue('eq-2', 'manufacturer', '');
      });

      await act(async () => {
        await result.current.commit();
      });

      // Only the valid row reaches the service.
      expect(mockBatchUpdate).toHaveBeenCalledWith('test-org', [
        { id: 'eq-1', version: '2024-01-01T00:00:00Z', data: { location: 'Site B' } },
      ]);

      await waitFor(() => {
        expect(toast.warning).toHaveBeenCalled();
      });
      // The successful eq-1 clears; the validation-rejected eq-2 stays dirty.
      expect(result.current.dirtyRows.has('eq-2')).toBe(true);
    });
  });
});
