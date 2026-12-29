import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getWorkOrderCosts,
  getWorkOrderCostsByWorkOrder,
  createWorkOrderCost,
  getWorkOrderCostById,
  deleteWorkOrderCostWithInventoryInfo,
  updateWorkOrderCostWithQuantityTracking,
} from './workOrderCostsService';

// Mock the supabase client
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: vi.fn(),
    auth: {
      getUser: vi.fn(),
      getClaims: vi.fn()
    }
  }
}));

// Mock the logger
vi.mock('@/utils/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn()
  }
}));

const { supabase } = await import('@/integrations/supabase/client');

function createCostSelectQuery(data: unknown) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data, error: null }),
  };
}

function createCostUpdateQuery(data: unknown) {
  return {
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data, error: null }),
  };
}

function createProfileQuery(name: string) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { name }, error: null }),
  };
}

function mockCostQuantityUpdateSequence(
  currentCost: Record<string, unknown>,
  updatedCost: Record<string, unknown>,
  profileName = 'John',
) {
  (supabase.from as ReturnType<typeof vi.fn>)
    .mockReturnValueOnce(createCostSelectQuery(currentCost))
    .mockReturnValueOnce(createCostUpdateQuery(updatedCost))
    .mockReturnValueOnce(createProfileQuery(profileName));
}

function createCostsListQuery(mockCosts: unknown, error: { message: string } | null = null) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
        range: vi.fn().mockResolvedValue({ data: mockCosts, error }),
  };
}

function createProfilesInQuery(mockProfiles: unknown, error: { message: string } | null = null) {
  return {
    select: vi.fn().mockReturnThis(),
    in: vi.fn().mockResolvedValue({ data: mockProfiles, error }),
  };
}

function mockCostsAndProfilesSequence(mockCosts: unknown, mockProfiles: unknown) {
  (supabase.from as ReturnType<typeof vi.fn>)
    .mockReturnValueOnce(createCostsListQuery(mockCosts))
    .mockReturnValueOnce(createProfilesInQuery(mockProfiles));
}

describe('workOrderCostsService', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('getWorkOrderCosts', () => {
    it('should fetch costs for a work order successfully', async () => {
      const mockCosts = [
        { id: 'cost-1', work_order_id: 'wo-1', description: 'Parts', quantity: 2, unit_price_cents: 1000, total_price_cents: 2000, created_by: 'user-1', created_at: '2024-01-01' },
        { id: 'cost-2', work_order_id: 'wo-1', description: 'Labor', quantity: 1, unit_price_cents: 5000, total_price_cents: 5000, created_by: 'user-2', created_at: '2024-01-02' }
      ];

      const mockProfiles = [
        { id: 'user-1', name: 'John Doe' },
        { id: 'user-2', name: 'Jane Smith' }
      ];

      mockCostsAndProfilesSequence(mockCosts, mockProfiles);

      const result = await getWorkOrderCosts('wo-1');

      expect(result).toHaveLength(2);
      expect(result[0].created_by_name).toBe('John Doe');
      expect(result[1].created_by_name).toBe('Jane Smith');
    });

    it('should return empty array when work order has no costs', async () => {
      const mockCostsQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
        range: vi.fn().mockResolvedValue({ data: [], error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockCostsQuery);

      const result = await getWorkOrderCosts('wo-1');

      expect(result).toHaveLength(0);
    });

    it('should validate organization_id when provided (multi-tenancy)', async () => {
      const mockWorkOrderQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: { id: 'wo-1', organization_id: 'org-1' }, error: null })
      };

      const mockCostsQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
        range: vi.fn().mockResolvedValue({ data: [], error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(mockWorkOrderQuery)
        .mockReturnValueOnce(mockCostsQuery);

      const result = await getWorkOrderCosts('wo-1', 'org-1');

      expect(result).toBeDefined();
      expect(supabase.from).toHaveBeenCalledWith('work_orders');
    });

    it('should return empty array when work order not found for organization', async () => {
      const mockWorkOrderQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST116', message: 'Not found' } })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockWorkOrderQuery);

      const result = await getWorkOrderCosts('wo-1', 'wrong-org');

      expect(result).toHaveLength(0);
    });

    it('should compute total_price_cents when the database value is null', async () => {
      const mockCosts = [
        { id: 'cost-1', work_order_id: 'wo-1', description: 'Parts', quantity: 2, unit_price_cents: 1000, total_price_cents: null, created_by: 'user-1', created_at: '2024-01-01' }
      ];

      mockCostsAndProfilesSequence(mockCosts, [{ id: 'user-1', name: 'John Doe' }]);

      const result = await getWorkOrderCosts('wo-1');

      expect(result[0].total_price_cents).toBe(2000);
    });

    it('should handle "Unknown" for profiles that cannot be resolved', async () => {
      const mockCosts = [
        { id: 'cost-1', work_order_id: 'wo-1', description: 'Parts', quantity: 1, unit_price_cents: 1000, total_price_cents: 1000, created_by: 'unknown-user', created_at: '2024-01-01' }
      ];

      mockCostsAndProfilesSequence(mockCosts, []);

      const result = await getWorkOrderCosts('wo-1');

      expect(result[0].created_by_name).toBe('Unknown');
    });

    it('should throw error on database failure', async () => {
      const mockCostsQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
        range: vi.fn().mockResolvedValue({ data: null, error: { message: 'Database error' } })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockCostsQuery);

      await expect(getWorkOrderCosts('wo-1')).rejects.toThrow();
    });
  });

  describe('createWorkOrderCost', () => {
    it('should create a cost item successfully', async () => {
      const costData = {
        work_order_id: 'wo-1',
        description: 'New parts',
        quantity: 3,
        unit_price_cents: 1500
      };

      const mockCreatedCost = {
        id: 'cost-new',
        ...costData,
        total_price_cents: 4500,
        created_by: 'user-1',
        created_at: '2024-01-10',
        updated_at: '2024-01-10'
      };

      (supabase.auth.getClaims as ReturnType<typeof vi.fn>).mockResolvedValue({
        data: { claims: { sub: 'user-1' } },
        error: null
      });

      const mockInsertQuery = { upsert: vi.fn().mockResolvedValue({ error: null }) };

      const mockProfileQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: { name: 'John Doe' }, error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(mockInsertQuery)
        .mockReturnValueOnce(createCostSelectQuery(mockCreatedCost))
        .mockReturnValueOnce(mockProfileQuery);

      const result = await createWorkOrderCost(costData);

      expect(result.id).toBe('cost-new');
      expect(result.created_by_name).toBe('John Doe');
    });

    it('should throw error when user is not authenticated', async () => {
      (supabase.auth.getClaims as ReturnType<typeof vi.fn>).mockResolvedValue({
        data: { claims: null },
        error: null
      });

      const costData = {
        work_order_id: 'wo-1',
        description: 'Parts',
        quantity: 1,
        unit_price_cents: 1000
      };

      await expect(createWorkOrderCost(costData)).rejects.toThrow('User not authenticated');
    });

    it('should throw error on database failure', async () => {
      (supabase.auth.getClaims as ReturnType<typeof vi.fn>).mockResolvedValue({
        data: { claims: { sub: 'user-1' } },
        error: null
      });

      const mockInsertQuery = { upsert: vi.fn().mockResolvedValue({ error: { message: 'Insert failed' } }) };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockInsertQuery);

      await expect(createWorkOrderCost({
        work_order_id: 'wo-1',
        description: 'Parts',
        quantity: 1,
        unit_price_cents: 1000
      })).rejects.toThrow();
    });
  });

  describe('getWorkOrderCostById', () => {
    it('should fetch a cost by ID successfully', async () => {
      const mockCost = {
        id: 'cost-1',
        work_order_id: 'wo-1',
        description: 'Parts',
        quantity: 2,
        unit_price_cents: 1000,
        total_price_cents: 2000,
        created_by: 'user-1'
      };

      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: mockCost, error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await getWorkOrderCostById('cost-1');

      expect(result).not.toBeNull();
      expect(result?.id).toBe('cost-1');
    });

    it('should return null when cost not found (PGRST116)', async () => {
      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST116', message: 'No rows' } })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await getWorkOrderCostById('non-existent');

      expect(result).toBeNull();
    });

    it('should throw error for other database errors', async () => {
      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: null, error: { code: 'OTHER', message: 'Database error' } })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      await expect(getWorkOrderCostById('cost-1')).rejects.toThrow();
    });
  });

  describe('deleteWorkOrderCostWithInventoryInfo', () => {
    it('should delete cost and return inventory info when linked', async () => {
      const mockCost = {
        id: 'cost-1',
        work_order_id: 'wo-1',
        description: 'Inventory part',
        quantity: 3,
        inventory_item_id: 'inv-1'
      };

      const mockDeleteQuery = {
        delete: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: mockCost, error: null }),
      };
      vi.mocked(supabase.from).mockReturnValueOnce(mockDeleteQuery as never);

      const result = await deleteWorkOrderCostWithInventoryInfo('cost-1');

      expect(result).not.toBeNull();
      expect(result?.inventory_item_id).toBe('inv-1');
      expect(result?.quantity).toBe(3);
    });

    it('should delete cost and return null when not linked to inventory', async () => {
      const mockCost = {
        id: 'cost-1',
        work_order_id: 'wo-1',
        description: 'Manual entry',
        quantity: 1,
        inventory_item_id: null
      };

      const mockDeleteQuery = {
        delete: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: mockCost, error: null }),
      };
      vi.mocked(supabase.from).mockReturnValueOnce(mockDeleteQuery as never);

      const result = await deleteWorkOrderCostWithInventoryInfo('cost-1');

      expect(result).toBeNull();
    });

    it('should throw error when cost not found', async () => {
      const mockCost = null;
      const mockDeleteQuery = {
        delete: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: mockCost, error: null }),
      };
      vi.mocked(supabase.from).mockReturnValueOnce(mockDeleteQuery as never);

      await expect(deleteWorkOrderCostWithInventoryInfo('non-existent')).rejects.toThrow('Cost item not found');
    });
  });

  describe('updateWorkOrderCostWithQuantityTracking', () => {
    it('should calculate positive delta when reducing quantity (return to inventory)', async () => {
      const mockCurrentCost = {
        id: 'cost-1',
        work_order_id: 'wo-1',
        description: 'Parts',
        quantity: 5,
        unit_price_cents: 1000,
        inventory_item_id: 'inv-1',
        created_by: 'user-1'
      };

      const mockUpdatedCost = {
        ...mockCurrentCost,
        quantity: 3,
        total_price_cents: 3000,
        updated_at: '2024-01-10'
      };

      mockCostQuantityUpdateSequence(mockCurrentCost, mockUpdatedCost);

      const result = await updateWorkOrderCostWithQuantityTracking('cost-1', { quantity: 3 });

      expect(result.inventoryAdjustment).not.toBeNull();
      expect(result.inventoryAdjustment?.delta).toBe(2); // 5 - 3 = 2 (returning 2 to inventory)
      expect(result.inventoryAdjustment?.inventory_item_id).toBe('inv-1');
    });

    it('should calculate negative delta when increasing quantity (taking from inventory)', async () => {
      const mockCurrentCost = {
        id: 'cost-1',
        work_order_id: 'wo-1',
        quantity: 2,
        inventory_item_id: 'inv-1',
        created_by: 'user-1'
      };

      const mockUpdatedCost = {
        ...mockCurrentCost,
        quantity: 5,
        updated_at: '2024-01-10'
      };

      mockCostQuantityUpdateSequence(mockCurrentCost, mockUpdatedCost);

      const result = await updateWorkOrderCostWithQuantityTracking('cost-1', { quantity: 5 });

      expect(result.inventoryAdjustment?.delta).toBe(-3); // 2 - 5 = -3 (taking 3 more)
    });

    it('should return null inventoryAdjustment when cost is not linked to inventory', async () => {
      const mockCurrentCost = {
        id: 'cost-1',
        quantity: 2,
        inventory_item_id: null,
        created_by: 'user-1'
      };

      const mockUpdatedCost = {
        ...mockCurrentCost,
        quantity: 5,
        updated_at: '2024-01-10'
      };

      mockCostQuantityUpdateSequence(mockCurrentCost, mockUpdatedCost);

      const result = await updateWorkOrderCostWithQuantityTracking('cost-1', { quantity: 5 });

      expect(result.inventoryAdjustment).toBeNull();
    });

    it('should return null inventoryAdjustment when quantity unchanged', async () => {
      const mockCurrentCost = {
        id: 'cost-1',
        quantity: 3,
        inventory_item_id: 'inv-1',
        created_by: 'user-1'
      };

      const mockUpdatedCost = {
        ...mockCurrentCost,
        description: 'Updated description',
        updated_at: '2024-01-10'
      };

      mockCostQuantityUpdateSequence(mockCurrentCost, mockUpdatedCost);

      const result = await updateWorkOrderCostWithQuantityTracking('cost-1', { description: 'Updated description' });

      expect(result.inventoryAdjustment).toBeNull();
    });

    it('should throw error when cost not found', async () => {
      const mockSelectQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST116' } })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockSelectQuery);

      await expect(updateWorkOrderCostWithQuantityTracking('non-existent', { quantity: 5 }))
        .rejects.toThrow('Cost item not found');
    });
  });
});

describe('getWorkOrderCostsByWorkOrder', () => {
  /** One page of cost rows, answered by `.range()`. */
  function costsPage(rows: unknown[]) {
    return {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: rows, error: null }),
    };
  }
  const row = (id: string, workOrderId: string) => ({
    id,
    work_order_id: workOrderId,
    created_by: 'user-1',
    quantity: 1,
    unit_price_cents: 100,
    total_price_cents: 100,
  });

  beforeEach(() => {
    vi.mocked(supabase.from).mockReset();
  });

  it('B4 includes the 1,001st charge in the single-ticket subtotal and refuses partial results', async () => {
    const first = costsPage(Array.from({ length: 1000 }, (_, i) => row(String(i), 'wo-1')));
    const second = costsPage([row('last', 'wo-1')]);
    vi.mocked(supabase.from)
      .mockReturnValueOnce(first as never)
      .mockReturnValueOnce(second as never)
      .mockReturnValueOnce(createProfilesInQuery([]) as never);
    const costs = await getWorkOrderCosts('wo-1');
    expect(costs.reduce((sum, cost) => sum + cost.total_price_cents, 0)).toBe(100100);

    second.range.mockResolvedValueOnce({ data: null, error: new Error('Lost page two') });
    vi.mocked(supabase.from).mockReturnValueOnce(first as never).mockReturnValueOnce(second as never);
    await expect(getWorkOrderCosts('wo-1')).rejects.toThrow('Lost page two');
  });

  it('gives every work order an entry, empty when it has no costs', async () => {
    vi.mocked(supabase.from)
      .mockReturnValueOnce(costsPage([row('cost-1', 'wo-1')]) as never)
      .mockReturnValueOnce(createProfilesInQuery([{ id: 'user-1', name: 'Alex' }]) as never);

    const costs = await getWorkOrderCostsByWorkOrder(['wo-1', 'wo-2']);

    expect(costs.get('wo-1')).toMatchObject([{ id: 'cost-1', created_by_name: 'Alex' }]);
    expect(costs.get('wo-2')).toEqual([]);
  });

  it('reads every page, so a long list is not cut off at the API row limit', async () => {
    const fullPage = Array.from({ length: 1000 }, (_, index) => row(`cost-${index}`, 'wo-1'));
    const second = costsPage([row('cost-last', 'wo-2')]);
    vi.mocked(supabase.from)
      .mockReturnValueOnce(costsPage(fullPage) as never)
      .mockReturnValueOnce(second as never)
      .mockReturnValueOnce(createProfilesInQuery([]) as never);

    const costs = await getWorkOrderCostsByWorkOrder(['wo-1', 'wo-2']);

    expect(costs.get('wo-1')).toHaveLength(1000);
    expect(costs.get('wo-2')).toMatchObject([{ id: 'cost-last' }]);
    expect(second.range).toHaveBeenCalledWith(1000, 1999);
  });

  it('fails when a page cannot be read, instead of answering with part of the costs', async () => {
    vi.mocked(supabase.from).mockReturnValueOnce({
      ...costsPage([]),
      range: vi.fn().mockResolvedValue({ data: null, error: new Error('Failed to fetch') }),
    } as never);

    await expect(getWorkOrderCostsByWorkOrder(['wo-1'])).rejects.toThrow('Failed to fetch');
  });
});
