import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InventoryItem } from '@/features/inventory/types/inventory';


const env = vi.hoisted(() => {
  return {
  organization: { id: 'org-1', name: 'Org' } as { id: string; name: string } | null,
  canManage: true,
  toasts: [] as { kind: string; message: string }[],
    rpc: vi.fn(),
  };
});

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: env.organization }),
}));
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canManageInventory: () => env.canManage }),
}));
vi.mock('sonner', () => ({
  toast: {
    success: (message: string) => env.toasts.push({ kind: 'success', message }),
    warning: (message: string) => env.toasts.push({ kind: 'warning', message }),
    error: (message: string) => env.toasts.push({ kind: 'error', message }),
  },
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: env.rpc } }));

const { useBulkEditInventory } = await import('./useBulkEditInventory');

function item(id: string, overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id,
    organization_id: 'org-1',
    name: `Item ${id}`,
    description: null,
    sku: null,
    external_id: null,
    quantity_on_hand: 50,
    low_stock_threshold: 5,
    location: 'A',
    location_address: null,
    location_city: null,
    location_country: null,
    location_lat: null,
    location_lng: null,
    location_state: null,
    default_unit_cost: 10,
    image_url: null,
    created_at: '2026-01-01T00:00:00Z',
    created_by: null,
    created_by_name: null,
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function setup(rows: InventoryItem[], options?: { canCommit?: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidated: unknown[] = [];
  const original = client.invalidateQueries.bind(client);
  client.invalidateQueries = (filters, opts) => {
    invalidated.push(filters?.queryKey);
    return original(filters, opts);
  };
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(() => useBulkEditInventory(rows, options), { wrapper: Wrapper });
  return { ...hook, invalidated };
}

async function commit(result: { current: { commit: () => Promise<void> } }) {
  await act(async () => {
    await result.current.commit().catch(() => undefined);
  });
}

describe('useBulkEditInventory commit', () => {
  beforeEach(() => {
    env.organization = { id: 'org-1', name: 'Org' };
    env.canManage = true;
    env.toasts = [];
    env.rpc.mockReset().mockResolvedValue({ data: 50, error: null });
  });

  it('refuses to commit without a selected organization', async () => {
    env.organization = null;
    const { result } = setup([item('a')]);
    act(() => result.current.setCellValue('a', 'location', 'B'));

    await commit(result);

    expect(env.toasts).toEqual([{ kind: 'error', message: 'Organization not selected' }]);
    expect(env.rpc).not.toHaveBeenCalled();
  });

  it('refuses to commit without inventory permission, unless the caller allows it', async () => {
    env.canManage = false;
    const denied = setup([item('a')]);
    act(() => denied.result.current.setCellValue('a', 'location', 'B'));
    await commit(denied.result);
    expect(env.toasts).toEqual([{ kind: 'error', message: 'You do not have permission to bulk edit inventory' }]);

    env.toasts = [];
    const allowed = setup([item('a')], { canCommit: true });
    act(() => allowed.result.current.setCellValue('a', 'location', 'B'));
    await commit(allowed.result);
    expect(env.toasts).toEqual([{ kind: 'success', message: 'Updated 1 item' }]);
  });

  it('keeps invalid rows dirty and never sends them', async () => {
    const { result } = setup([item('a'), item('b')]);
    act(() => {
      result.current.setCellValue('a', 'name', '');
      result.current.setCellValue('b', 'quantity_on_hand', 1.5);
    });

    await commit(result);

    expect(env.rpc).not.toHaveBeenCalled();
    expect(env.toasts).toEqual([{ kind: 'error', message: 'Failed to update 2 of 2 items' }]);
    expect(result.current.dirtyCount).toBe(2);
  });

  it('keeps edits to rows no longer loaded dirty', async () => {
    const { result } = setup([item('a')]);
    act(() => result.current.setCellValue('ghost', 'quantity_on_hand', 3));

    await commit(result);

    expect(env.rpc).not.toHaveBeenCalled();
    expect(env.toasts).toEqual([{ kind: 'error', message: 'Failed to update 1 of 1 item' }]);
  });

  it('reports failure when the RPC does not acknowledge the row', async () => {
    env.rpc.mockResolvedValue({ data: null, error: null });
    const { result } = setup([item('a')]);
    act(() => result.current.setCellValue('a', 'sku', 'NEW'));

    await commit(result);

    expect(env.toasts).toEqual([{ kind: 'error', message: 'Failed to update 1 of 1 item' }]);
    expect(result.current.dirtyRows.get('a')).toEqual({ sku: 'NEW' });
  });

  it('reports a generic failure for a quantity adjustment rejected with a non-Error value', async () => {
    env.rpc.mockRejectedValueOnce('rpc down');
    const { result } = setup([item('a'), item('b')]);
    act(() => {
      result.current.setCellValue('a', 'quantity_on_hand', 55);
      result.current.setCellValue('b', 'location', 'Z');
    });

    await commit(result);

    expect(env.rpc).toHaveBeenCalledWith('save_inventory_grid_row', expect.objectContaining({
      p_item_id: 'a', p_changes: { quantity_on_hand: 55 },
    }));
    expect(env.toasts).toEqual([{ kind: 'warning', message: 'Updated 1 of 2; 1 failed' }]);
    expect([...result.current.dirtyRows.keys()]).toEqual(['a']);
  });

  it('acknowledges an already applied absolute quantity without another write', async () => {
    const client = new QueryClient();
    const Wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(({ rows }) => useBulkEditInventory(rows), {
      wrapper: Wrapper,
      initialProps: { rows: [item('a', { quantity_on_hand: 50 })] },
    });
    act(() => result.current.setCellValue('a', 'quantity_on_hand', 60));
    rerender({ rows: [item('a', { quantity_on_hand: 60 })] });

    await commit(result);

    expect(env.rpc).not.toHaveBeenCalled();
    expect(env.toasts).toEqual([{ kind: 'success', message: 'Updated 1 item' }]);
    expect(result.current.dirtyCount).toBe(0);
  });

  it('still fails a row whose metadata failed without an error message', async () => {
    env.rpc.mockResolvedValue({ data: null, error: { message: '' } });
    const { result } = setup([item('a')]);
    act(() => result.current.setCellValue('a', 'location', 'Q'));

    await commit(result);

    expect(env.toasts).toEqual([{ kind: 'error', message: 'Failed to update 1 of 1 item' }]);
    expect(result.current.dirtyCount).toBe(1);
  });

  it('saves metadata and quantity together, clears them, and refreshes inventory queries', async () => {
    const { result, invalidated } = setup([item('a'), item('b')]);
    act(() => {
      result.current.setCellValue('a', 'location', 'B');
      result.current.setCellValue('a', 'quantity_on_hand', 40);
      result.current.setCellValue('b', 'default_unit_cost', 12.5);
    });

    await commit(result);

    expect(env.rpc).toHaveBeenCalledTimes(2);
    expect(env.rpc).toHaveBeenCalledWith('save_inventory_grid_row', expect.objectContaining({
      p_item_id: 'a', p_changes: { location: 'B', quantity_on_hand: 40 },
    }));
    expect(env.rpc).toHaveBeenCalledWith('save_inventory_grid_row', expect.objectContaining({
      p_item_id: 'b', p_changes: { default_unit_cost: 12.5 },
    }));
    expect(env.toasts).toEqual([{ kind: 'success', message: 'Updated 2 items' }]);
    expect(result.current.dirtyCount).toBe(0);
    expect(invalidated).toEqual(
      expect.arrayContaining([['inventory-item', 'org-1', 'a'], ['inventory-transactions', 'org-1', 'b']]),
    );
  });

  it('skips cache refresh if the organization is cleared while the commit is in flight', async () => {
    let release: () => void = () => undefined;
    env.rpc.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ data: 50, error: null });
    }));
    const { result, invalidated, rerender } = setup([item('a')]);
    act(() => result.current.setCellValue('a', 'location', 'B'));

    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.commit();
    });
    await waitFor(() => expect(env.rpc).toHaveBeenCalledTimes(1));
    env.organization = null;
    rerender();
    await act(async () => {
      release();
      await pending;
    });

    expect(env.toasts).toEqual([{ kind: 'success', message: 'Updated 1 item' }]);
    expect(result.current.dirtyCount).toBe(0);
    expect(invalidated).toEqual([]);
  });
});
