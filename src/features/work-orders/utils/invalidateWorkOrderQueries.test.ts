import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import {
  invalidateWorkOrderCaches,
  invalidateWorkOrderLists,
  invalidateWorkOrderRecord,
} from './invalidateWorkOrderQueries';

describe('invalidateWorkOrderQueries', () => {
  it('invalidates the detail record key used by WorkOrderDetails', () => {
    const queryClient = new QueryClient();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');

    invalidateWorkOrderRecord(queryClient, 'org-1', 'wo-1');

    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['work-orders', 'detail', 'org-1', 'wo-1'],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['work-orders', 'org-1', 'wo-1'],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['workOrder', 'org-1', 'wo-1'],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['workOrder', 'enhanced', 'org-1', 'wo-1'],
    });
  });

  it('invalidates list caches for the organization', () => {
    const queryClient = new QueryClient();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');

    invalidateWorkOrderLists(queryClient, 'org-1');

    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['work-orders', 'list'],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['enhanced-work-orders', 'org-1'],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['workOrders', 'org-1'],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['work-orders', 'org-1', 'paged'],
    });
  });

  it('invalidates team dashboards and setup only for the affected shop', () => {
    const client = new QueryClient();
    const keys = ['team-based-dashboard-stats', 'team-based-recent-work-orders', 'team-fleet-efficiency', 'dashboard-trends', 'first-job'];
    for (const key of keys) {
      client.setQueryData([key, 'a', 'east'], 1);
      client.setQueryData([key, 'b', 'east'], 2);
    }
    invalidateWorkOrderLists(client, 'a');
    for (const key of keys) {
      expect(client.getQueryState([key, 'a', 'east'])?.isInvalidated).toBe(true);
      expect(client.getQueryState([key, 'b', 'east'])?.isInvalidated).toBe(false);
    }
  });

  it('invalidates record and list caches together', () => {
    const queryClient = new QueryClient();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');

    invalidateWorkOrderCaches(queryClient, 'org-1', 'wo-1');

    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['work-orders', 'detail', 'org-1', 'wo-1'],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['enhanced-work-orders', 'org-1'],
    });
  });
});
