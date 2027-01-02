import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteEquipmentCascade, getEquipmentDeletionImpact } from './deleteEquipmentService';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));

describe('equipment deletion', () => {
  beforeEach(() => { rpc.mockReset(); });
  it.each(['Administrator required', 'Equipment retained'])('D1 propagates %s without partial client writes', async message => {
    rpc.mockResolvedValue({ error: new Error(message) });
    await expect(deleteEquipmentCascade('unit', 'shop')).rejects.toThrow(message);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('delete_equipment_atomic', { p_org: 'shop', p_equipment: 'unit' });
  });
  it('D1 waits for the transaction', async () => {
    rpc.mockResolvedValue({ error: null });
    await expect(deleteEquipmentCascade('unit', 'shop')).resolves.toBeUndefined();
  });
  it('S10 uses one aggregate for all images and orders', async () => {
    const data = { workOrders: 1001, pmCount: 1, workOrderImages: 1, equipmentNoteImages: 0 };
    rpc.mockResolvedValue({ data });
    expect(await getEquipmentDeletionImpact('unit')).toEqual(data);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('equipment_delete_impact', { p_equipment: 'unit' });
  });
});
