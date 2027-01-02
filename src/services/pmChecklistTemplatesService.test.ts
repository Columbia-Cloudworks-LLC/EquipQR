import { vi, describe, it, expect, beforeEach, type Mock } from 'vitest';
import { 
  pmChecklistTemplatesService,
  generateSectionsSummary, 
  templateToSummary,
  type PMTemplate 
} from '@/features/pm-templates/services/pmChecklistTemplatesService';

// Create configurable mock return values
interface SupabaseResponse<T> {
  data: T | null;
  error: Error | { code: string } | null;
}

let mockListResult: SupabaseResponse<PMTemplate[]>;
let mockSingleResult: Promise<SupabaseResponse<PMTemplate>>;

interface MockChain {
  table: string;
  select: Mock;
  insert: Mock;
  update: Mock;
  delete: Mock;
  eq: Mock;
  or: Mock;
  order: Mock;
}

// Every query builder handed out by the mocked `supabase.from`, in call order.
const { createdChains } = vi.hoisted(() => ({ createdChains: [] as MockChain[] }));

function onlyChain(): MockChain {
  expect(createdChains).toHaveLength(1);
  return createdChains[0];
}

// Mock Supabase client with proper fluent interface
vi.mock('@/integrations/supabase/client', () => {
  const createMockChain = (table: string) => {
    const chain = {
      table,
      select: vi.fn().mockReturnThis(),
      insert: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      delete: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      nullsFirst: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(() => mockSingleResult),
      single: vi.fn(() => mockSingleResult || Promise.resolve({ data: null, error: null })),
      then: vi.fn((callback) => {
        const result = mockListResult || { data: [], error: null };
        return Promise.resolve(result).then(callback);
      })
    };
    
    // Add proper promise interface
    Object.setPrototypeOf(chain, Promise.prototype);
    createdChains.push(chain);
    return chain;
  };

  return {
    supabase: {
      from: vi.fn((table: string) => createMockChain(table))
    }
  };
});

// Mock nanoid
vi.mock('nanoid', () => ({
  nanoid: () => 'mock-id-123'
}));

const mockChecklistItem = {
  id: 'item-1',
  title: 'Check Oil',
  description: 'Check engine oil level',
  section: 'Engine',
  condition: null,
  required: true,
  notes: ''
};

const mockTemplate: PMTemplate = {
  id: 'template-1',
  organization_id: 'org-1',
  name: 'Test Template',
  description: 'Test description',
  is_protected: false,
  template_data: [mockChecklistItem],
  interval_value: null,
  interval_type: null,
  created_by: 'user-1',
  updated_by: null,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z'
};

describe('pmChecklistTemplatesService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createdChains.length = 0;
    // Reset mock return values
    mockListResult = { data: [], error: null };
    mockSingleResult = Promise.resolve({ data: null, error: null });
  });

  describe('listTemplates', () => {
    it('fetches templates for organization', async () => {
      mockListResult = { data: [mockTemplate], error: null };
      
      const result = await pmChecklistTemplatesService.listTemplates('org-1');
      expect(result).toEqual([mockTemplate]);

      const chain = onlyChain();
      expect(chain.table).toBe('pm_checklist_templates');
      expect(chain.or).toHaveBeenCalledWith('organization_id.is.null,organization_id.eq.org-1');
      expect(chain.order).toHaveBeenNthCalledWith(1, 'organization_id', { nullsFirst: true });
      expect(chain.order).toHaveBeenNthCalledWith(2, 'name');
    });

    it('handles database errors', async () => {
      mockListResult = { data: null, error: new Error('Database error') };
      
      await expect(pmChecklistTemplatesService.listTemplates('org-1')).rejects.toThrow('Database error');
    });
  });

  describe('getTemplate', () => {
    it('fetches template by ID', async () => {
      mockSingleResult = Promise.resolve({ data: mockTemplate, error: null });
      
      const result = await pmChecklistTemplatesService.getTemplate('template-1');
      expect(result).toEqual(mockTemplate);

      const chain = onlyChain();
      expect(chain.table).toBe('pm_checklist_templates');
      expect(chain.eq).toHaveBeenCalledTimes(1);
      expect(chain.eq).toHaveBeenCalledWith('id', 'template-1');
    });

    it('returns null when template not found', async () => {
      mockSingleResult = Promise.resolve({ data: null, error: null });
      
      const result = await pmChecklistTemplatesService.getTemplate('non-existent');
      expect(result).toBeNull();
    });

    it('throws on database error', async () => {
      mockSingleResult = Promise.resolve({ data: null, error: new Error('Database error') });
      
      await expect(pmChecklistTemplatesService.getTemplate('template-1')).rejects.toThrow('Database error');
    });
  });

  describe('createTemplate', () => {
    it('creates a new template', async () => {
      mockSingleResult = Promise.resolve({ data: mockTemplate, error: null });
      
      const result = await pmChecklistTemplatesService.createTemplate({
        organizationId: 'org-1',
        name: 'Test Template',
        description: 'Test description',
        template_data: [{ ...mockChecklistItem, condition: 2, notes: 'carried over' }],
        created_by: 'user-1'
      });
      expect(result).toEqual(mockTemplate);

      const chain = onlyChain();
      expect(chain.table).toBe('pm_checklist_templates');
      expect(chain.insert).toHaveBeenCalledWith({
        organization_id: 'org-1',
        name: 'Test Template',
        description: 'Test description',
        template_data: [{ ...mockChecklistItem, id: 'mock-id-123', condition: null, notes: '' }],
        interval_value: null,
        interval_type: null,
        created_by: 'user-1',
        updated_by: 'user-1',
      });
    });
  });

  describe('updateTemplate', () => {
    it('updates existing template', async () => {
      const updates = {
        name: 'Updated Template',
        description: 'Updated description'
      };
      const updatedTemplate = { ...mockTemplate, ...updates, updated_by: 'user-1' };
      
      mockSingleResult = Promise.resolve({ data: updatedTemplate, error: null });

      const result = await pmChecklistTemplatesService.updateTemplate('template-1', { ...updates, updated_by: 'user-1' });
      expect(result).toEqual(updatedTemplate);

      const chain = onlyChain();
      expect(chain.table).toBe('pm_checklist_templates');
      expect(chain.update).toHaveBeenCalledWith({
        name: 'Updated Template',
        description: 'Updated description',
        updated_by: 'user-1',
      });
      expect(chain.eq).toHaveBeenCalledTimes(1);
      expect(chain.eq).toHaveBeenCalledWith('id', 'template-1');
    });
  });

  describe('deleteTemplate', () => {
    it('deletes template by ID', async () => {
      mockListResult = { data: null, error: null };

      await expect(pmChecklistTemplatesService.deleteTemplate('template-1')).resolves.toBeUndefined();

      const chain = onlyChain();
      expect(chain.table).toBe('pm_checklist_templates');
      expect(chain.delete).toHaveBeenCalledTimes(1);
      expect(chain.eq).toHaveBeenCalledTimes(1);
      expect(chain.eq).toHaveBeenCalledWith('id', 'template-1');
    });
  });
});

describe('Helper Functions', () => {
  describe('generateSectionsSummary', () => {
    it('counts items by section', () => {
      const templateData = [
        { id: '1', section: 'Engine', title: 'Item 1', description: '', condition: null, required: false, notes: '' },
        { id: '2', section: 'Engine', title: 'Item 2', description: '', condition: null, required: false, notes: '' },
        { id: '3', section: 'Safety', title: 'Item 3', description: '', condition: null, required: false, notes: '' }
      ];

      const result = generateSectionsSummary(templateData);

      expect(result).toEqual([
        { name: 'Engine', count: 2 },
        { name: 'Safety', count: 1 }
      ]);
    });
  });

  describe('templateToSummary', () => {
    it('converts template to summary format', () => {
      const result = templateToSummary(mockTemplate);

      expect(result).toEqual({
        id: 'template-1',
        name: 'Test Template',
        description: 'Test description',
        is_protected: false,
        organization_id: 'org-1',
        interval_value: null,
        interval_type: null,
        sections: [{ name: 'Engine', count: 1 }],
        itemCount: 1
      });
    });

    it('handles string JSON template_data', () => {
      const templateWithStringData = {
        ...mockTemplate,
        template_data: JSON.stringify([mockChecklistItem])
      } as unknown as PMTemplate;

      const result = templateToSummary(templateWithStringData);

      expect(result.itemCount).toBe(1);
      expect(result.sections).toEqual([{ name: 'Engine', count: 1 }]);
    });

    it('handles malformed template_data', () => {
      const templateWithMalformedData = {
        ...mockTemplate,
        template_data: 'invalid json'
      } as unknown as PMTemplate;

      const result = templateToSummary(templateWithMalformedData);

      expect(result.itemCount).toBe(0);
      expect(result.sections).toEqual([]);
    });
  });
});