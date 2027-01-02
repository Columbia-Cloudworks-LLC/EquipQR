import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EquipmentService, type EquipmentCreateData } from './EquipmentService';

// Mock the supabase client
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: vi.fn()
  }
}));

vi.mock('@/services/imageUploadService', () => ({
  batchResolveEquipmentDisplayImageUrls: vi.fn((refs: (string | null | undefined)[]) =>
    Promise.resolve(refs.map(ref => (ref ? 'https://signed.example/equipment.jpg' : null)))
  ),
  withResolvedEquipmentImages: vi.fn(<T extends { image_url?: string | null }>(rows: T[]) =>
    Promise.resolve(rows.map(row => ({
      ...row,
      image_url: row.image_url ? 'https://signed.example/equipment.jpg' : row.image_url ?? null,
    })))
  ),
}));

vi.mock('@/features/equipment/utils/equipmentTeamFlatten', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/equipment/utils/equipmentTeamFlatten')>();
  return {
    ...actual,
    flattenAndResolveEquipmentImages: vi.fn(actual.flattenAndResolveEquipmentImages),
  };
});

const { supabase } = await import('@/integrations/supabase/client');

describe('EquipmentService', () => {
  const organizationId = 'test-org';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getAll', () => {
    it('should fetch all equipment successfully', async () => {
      const mockEquipment = [
        { id: 'eq-1', name: 'Equipment 1', organization_id: 'test-org', status: 'active' },
        { id: 'eq-2', name: 'Equipment 2', organization_id: 'test-org', status: 'maintenance' }
      ];

      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        order: vi.fn().mockResolvedValue({ data: mockEquipment, error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.getAll(organizationId);
      
      expect(result.success).toBe(true);
      expect(result.data).toBeInstanceOf(Array);
      expect(result.data?.length).toBeGreaterThan(0);
    });

    it('should filter equipment by status', async () => {
      const mockEquipment = [
        { id: 'eq-1', name: 'Equipment 1', organization_id: 'test-org', status: 'active' }
      ];

      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        order: vi.fn().mockResolvedValue({ data: mockEquipment, error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.getAll(organizationId, { status: 'active' });

      expect(result.success).toBe(true);
      expect(mockQuery.eq).toHaveBeenCalledWith('organization_id', organizationId);
      expect(mockQuery.eq).toHaveBeenCalledWith('status', 'active');
    });

    it('should filter equipment by location', async () => {
      const location = 'Warehouse A';
      const mockEquipment = [
        { id: 'eq-1', name: 'Equipment 1', organization_id: 'test-org', location }
      ];

      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        ilike: vi.fn().mockReturnThis(),
        order: vi.fn().mockResolvedValue({ data: mockEquipment, error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.getAll(organizationId, { location });

      expect(result.success).toBe(true);
      expect(mockQuery.ilike).toHaveBeenCalledWith('location', '%Warehouse A%');
    });

    it('should apply pagination correctly', async () => {
      const mockEquipment = [
        { id: 'eq-1', name: 'Equipment 1', organization_id: 'test-org' }
      ];

      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        range: vi.fn().mockResolvedValue({ data: mockEquipment, error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.getAll(organizationId, {}, { page: 2, limit: 2 });

      expect(result.success).toBe(true);
      // Page 2 of 2-per-page is rows 2..3 (inclusive, zero-based).
      expect(mockQuery.range).toHaveBeenCalledWith(2, 3);
    });
  });

  describe('getById', () => {
    it('should fetch equipment by id successfully', async () => {
      const mockEquipment = { id: 'eq-1', name: 'Equipment 1', organization_id: 'test-org' };

      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: mockEquipment, error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.getById(organizationId, 'eq-1');
      
      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      expect(result.data?.id).toBe('eq-1');
    });

    it('should handle non-existent equipment', async () => {
      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: { message: 'Not found' } })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.getById(organizationId, 'non-existent');
      
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('does not query when the caller has no accessible teams', async () => {
      const result = await EquipmentService.getById(organizationId, 'eq-1', {
        userTeamIds: [],
        isOrgAdmin: false,
      });

      expect(supabase.from).not.toHaveBeenCalled();
      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not found/i);
    });

    it('scopes the fetch to the caller accessible teams', async () => {
      const mockEquipment = { id: 'eq-1', name: 'Equipment 1', organization_id: 'test-org', team_id: 'team-cs' };

      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: mockEquipment, error: null }),
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.getById(organizationId, 'eq-1', {
        userTeamIds: ['team-cs'],
        isOrgAdmin: false,
      });

      expect(result.success).toBe(true);
      expect(mockQuery.in).toHaveBeenCalledWith('team_id', ['team-cs']);
    });
  });

  describe('create', () => {
    it('recovers a previously saved setup machine by organization and request ID after a lost response', async () => {
      const data = { name: 'Loader', manufacturer: 'Shop', model: 'L', serial_number: 'SN',
        location: 'Yard', installation_date: '2024-01-01', status: 'active' as const };
      const chain = {
        insert: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
        single: vi.fn()
          .mockResolvedValueOnce({ error: { code: '23505' } })
          .mockResolvedValueOnce({ data: { ...data, id: 'same-machine' }, error: null }),
      };
      vi.mocked(supabase.from, { partial: true }).mockReturnValue(chain);
      const result = await EquipmentService.create(organizationId, data, 'same-machine');
      expect(chain.insert).toHaveBeenCalledWith(expect.objectContaining({ id: 'same-machine' }));
      expect(chain.eq).toHaveBeenCalledWith('organization_id', organizationId);
      expect(chain.eq).toHaveBeenCalledWith('id', 'same-machine');
      expect(result.data?.id).toBe('same-machine');
    });

    it('should create equipment successfully', async () => {
      const equipmentData = {
        name: 'Test Equipment',
        manufacturer: 'Test Manufacturer',
        model: 'Test Model',
        serial_number: '12345',
        status: 'active' as const,
        location: 'Test Location',
        installation_date: '2024-01-01',
        warranty_expiration: '2025-01-01',
        last_maintenance: '2024-01-01'
      };

      const mockEquipment = { id: 'eq-new', ...equipmentData, organization_id: 'test-org' };

      const mockQuery = {
        insert: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: mockEquipment, error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.create(organizationId, equipmentData);
      
      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      expect(result.data?.name).toBe(equipmentData.name);
    });

    it('should validate required fields', async () => {
      interface IncompleteEquipmentData {
        name: string;
        status: 'active';
        location: string;
        installation_date: string;
        warranty_expiration: string;
        last_maintenance: string;
        // Missing required fields like manufacturer, model, serial_number
      }
      
      const incompleteData: IncompleteEquipmentData = {
        name: 'Test Equipment',
        status: 'active' as const,
        location: 'Test Location',
        installation_date: '2024-01-01',
        warranty_expiration: '2025-01-01',
        last_maintenance: '2024-01-01'
      };

      const result = await EquipmentService.create(organizationId, incompleteData as EquipmentCreateData);
      
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe('update', () => {
    it('should update equipment successfully', async () => {
      const updateData = {
        name: 'Updated Equipment',
        status: 'maintenance' as const
      };

      const mockEquipment = { id: 'eq-1', ...updateData, organization_id: 'test-org' };

      const mockQuery = {
        update: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: mockEquipment, error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.update(organizationId, 'eq-1', updateData);
      
      expect(result.success).toBe(true);
      expect(result.data?.name).toBe(updateData.name);
      expect(result.data?.status).toBe(updateData.status);
    });

    it('should handle non-existent equipment update', async () => {
      const mockQuery = {
        update: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
      };

      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.update(organizationId, 'non-existent', { name: 'Updated' });
      
      expect(result.success).toBe(false);
      expect(result.error).toContain('Equipment changed or unavailable');
    });
  });

  describe('findBySerial', () => {
    it('returns null without querying when the serial is blank', async () => {
      const result = await EquipmentService.findBySerial(organizationId, '   ');

      expect(result.success).toBe(true);
      expect(result.data).toBeNull();
      expect(supabase.from as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
    });

    it('returns a minimal match (with team name) when an existing serial is found', async () => {
      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: {
            id: 'eq-existing',
            name: 'JLG 519',
            manufacturer: 'JLG',
            model: '519',
            serial_number: '123456789',
            status: 'active',
            team_id: 'team-1',
            team: { name: '3-A Equipment' },
          },
          error: null,
        }),
      };
      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.findBySerial(organizationId, '123456789');

      expect(result.success).toBe(true);
      expect(result.data).toEqual({
        id: 'eq-existing',
        name: 'JLG 519',
        manufacturer: 'JLG',
        model: '519',
        serial_number: '123456789',
        status: 'active',
        team_id: 'team-1',
        team_name: '3-A Equipment',
      });
    });

    it('returns null when no equipment has the serial', async () => {
      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      };
      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.findBySerial(organizationId, 'no-match');

      expect(result.success).toBe(true);
      expect(result.data).toBeNull();
    });
  });

  describe('getFilteredList', () => {
    it('selects only released records before pagination without filtering on an invalid status', async () => {
      const query = {
        select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
        not: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
        range: vi.fn().mockResolvedValue({ data: [], count: 0, error: null }),
      };
      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(query);
      const result = await EquipmentService.getFilteredList(organizationId, { status: 'archived' }, { page: 1, pageSize: 10 });
      expect(result.success).toBe(true);
      expect(query.not).toHaveBeenCalledWith('service_released_at', 'is', null);
      expect(query.eq).not.toHaveBeenCalledWith('status', 'archived');
    });

    it('searches existing unit numbers and omits the non-existent qr_code column', async () => {
      const mockSelect = vi.fn().mockReturnThis();
      const mockQuery = {
        select: mockSelect,
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        or: vi.fn().mockReturnThis(),
        gte: vi.fn().mockReturnThis(),
        lte: vi.fn().mockReturnThis(),
        lt: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        range: vi.fn().mockResolvedValue({ data: [], count: 0, error: null }),
      };
      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      await EquipmentService.getFilteredList(organizationId, { search: 'EX-0014' }, { page: 1, pageSize: 10 });

      expect(mockQuery.or).toHaveBeenCalledWith(expect.stringContaining('custom_attributes->>unit_number.ilike.%EX-0014%'));

      expect(mockQuery.is).toHaveBeenCalledWith('service_released_at', null);
      expect(mockSelect).toHaveBeenCalled();
      const selectArg = mockSelect.mock.calls[0][0] as string;
      expect(selectArg).not.toMatch(/\bqr_code\b/);
      expect(selectArg).toContain('id');
      expect(selectArg).toContain('warranty_expiration');
      expect(selectArg).toContain('team:team_id(id, name)');
    });

    it('resolves equipment images before returning paginated rows', async () => {
      const { flattenAndResolveEquipmentImages } = await import(
        '@/features/equipment/utils/equipmentTeamFlatten'
      );
      const mockRows = [
        {
          id: 'eq-1',
          name: 'Forklift',
          organization_id: organizationId,
          status: 'active',
          image_url: 'org/equipment/eq-1/photo.jpg',
          team: { id: 't1', name: 'Crew' },
        },
      ];
      const mockQuery = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        is: vi.fn().mockReturnThis(),
        or: vi.fn().mockReturnThis(),
        gte: vi.fn().mockReturnThis(),
        lte: vi.fn().mockReturnThis(),
        lt: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        range: vi.fn().mockResolvedValue({ data: mockRows, count: 1, error: null }),
      };
      (supabase.from as ReturnType<typeof vi.fn>).mockReturnValue(mockQuery);

      const result = await EquipmentService.getFilteredList(organizationId, {}, { page: 1, pageSize: 10 });

      expect(flattenAndResolveEquipmentImages).toHaveBeenCalledWith(mockRows);
      expect(result.success).toBe(true);
      expect(result.data?.data[0].image_url).toBe('https://signed.example/equipment.jpg');
      expect(result.data?.data[0].team_name).toBe('Crew');
    });
  });
});
