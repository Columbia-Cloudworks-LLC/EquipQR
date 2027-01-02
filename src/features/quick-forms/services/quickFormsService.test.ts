import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createQuickForm, deleteQuickForm, updateQuickForm } from './quickFormsService';

const db = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), eq: vi.fn(), single: vi.fn(), maybeSingle: vi.fn(), update: vi.fn(),
  delete: vi.fn(), select: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: db }));

describe('quick form write confirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.from.mockReturnThis();
    db.delete.mockReturnThis();
    db.update.mockReturnThis();
    db.eq.mockReturnThis();
    db.select.mockReturnThis();
  });

  it('accepts a committed form without a second read that could invite a duplicate', async () => {
    db.rpc.mockResolvedValue({ data: [{ quick_form_id: 'created', raw_token: 'example' }], error: null });
    await expect(createQuickForm({
      organizationId: 'org', name: 'Time sheet', formData: { fields: [] },
    })).resolves.toBe('created');
    expect(db.from).not.toHaveBeenCalled();
  });

  it('refuses to overwrite a newer version of the form', async () => {
    db.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(updateQuickForm({
      organizationId: 'org', formId: 'form', name: 'Edited', expectedUpdatedAt: 'original',
    })).rejects.toThrow(/changed/);
    expect(db.eq).toHaveBeenCalledWith('updated_at', 'original');
  });

  it('requires the deleted record in the active organization', async () => {
    db.single.mockResolvedValue({ data: null, error: null });
    await expect(deleteQuickForm('form', 'org')).rejects.toThrow();
    expect(db.eq).toHaveBeenCalledWith('organization_id', 'org');
    db.single.mockResolvedValue({ data: { id: 'form' }, error: null });
    await expect(deleteQuickForm('form', 'org')).resolves.toBeUndefined();
  });
});
