import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPM, deletePM } from '@/features/pm-templates/services/preventativeMaintenanceService';
import { getEquipmentCurrentWorkingHours, updateEquipmentWorkingHours } from '@/features/equipment/services/equipmentWorkingHoursService';
import { EquipmentService } from '@/features/equipment/services/EquipmentService';
import { syncWorkOrderOfflineUpdate } from './offlineQueueWorkOrderUpdate';

const stub = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: stub }));
vi.mock('@/lib/authClaims', () => ({ getAuthClaims: async () => ({ sub: 'worker' }) }));

function chain() {
  const row = {
    insert: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(), delete: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), single: vi.fn(), maybeSingle: vi.fn(),
  };
  stub.from.mockReturnValue(row);
  return row;
}

describe('offline write contracts', () => {
  beforeEach(() => vi.clearAllMocks());

  it('M1 preserves a missing initial reading as a distinct baseline from zero', async () => {
    const data = chain();
    data.single.mockResolvedValueOnce({ data: { working_hours: null }, error: null });
    await expect(getEquipmentCurrentWorkingHours('eq')).resolves.toBeNull();
  });

  it('M2 surfaces application failures on online and queued readings', async () => {
    const data = { equipmentId: 'eq', newHours: 114, requestId: 'key' };
    stub.rpc.mockResolvedValue({ data: { success: false, error: 'Equipment not found' }, error: null });
    await expect(updateEquipmentWorkingHours(data)).rejects.toThrow('rejected');
    await expect(updateEquipmentWorkingHours(data, 'shop')).rejects.toThrow('rejected');
    stub.rpc.mockResolvedValue({ data: { success: true }, error: null });
    await updateEquipmentWorkingHours(data, 'shop');
    expect(stub.rpc).toHaveBeenLastCalledWith('record_meter_once', {
      p_org: 'shop', p_key: 'key', p_body: { equipmentId: 'eq', newHours: 114 },
    });
  });

  it('P2 treats a concurrent zero-row deletion as a conflict', async () => {
    const query = chain();
    query.maybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await deletePM('pm', 'shop', { status: 'pending', version: 'v1' })).toBe(false);
    expect(query.eq).toHaveBeenCalledWith('updated_at', 'v1');
    expect(query.eq).toHaveBeenCalledWith('status', 'pending');
  });

  it('P3 recovers the original signed checklist on duplicate delivery', async () => {
    const query = chain();
    const saved = { id: 'key', updated_at: 'v2', status: 'completed', checklist_data: [{ id: 'signed' }] };
    for (let n = 0; n < 2; n++) {
      query.single.mockResolvedValueOnce({ error: { code: '23505' } }).mockResolvedValueOnce({ data: saved });
      const result = await createPM({ workOrderId: 'job', equipmentId: 'eq', organizationId: 'shop', checklistData: [] }, 'key');
      expect(result).toEqual(saved);
    }
    expect(query.eq).toHaveBeenCalledWith('equipment_id', 'eq');
    expect(query.update).not.toHaveBeenCalled();
  });

  it('E1 recovers only the same device id for both quick and full equipment entry', async () => {
    const query = chain();
    const input = { name: 'Lift', manufacturer: 'Brand', model: 'Model', serial_number: '123', team_id: 'team' };
    const saved = { ...input, id: 'device' };
    for (const quick of [true, false]) {
      query.single.mockResolvedValueOnce({ error: { code: '23505' } }).mockResolvedValueOnce({ data: saved });
      const result = await (quick ? EquipmentService.createQuick('shop', input, 'device') :
        EquipmentService.create('shop', { ...input, installation_date: '2026-01-01', status: 'active', location: 'shop' }, 'device'));
      expect(result.data).toEqual(saved);
      expect(query.insert).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'device', organization_id: 'shop' }));
      expect(query.eq).toHaveBeenCalledWith('id', 'device');
    }
  });

  it('keeps the saved equipment revision distinct from the current equipment row', async () => {
    const current = { id: 'eq', location: 'Yard', updated_at: 'v3' };
    const save = () => EquipmentService.update('shop', 'eq', { location: 'Garage' }, 'v1', 'key');
    stub.rpc.mockResolvedValueOnce({ error: { message: 'TypeError: Failed to fetch' } })
      .mockResolvedValueOnce({ data: [{ equipment_row: current, saved_revision: 'v2' }] })
      .mockResolvedValueOnce({ data: [] });
    expect((await save()).error).toContain('Failed to fetch');
    expect(await save()).toMatchObject({ success: true, data: current, savedRevision: 'v2' });
    expect(stub.rpc).toHaveBeenLastCalledWith('edit_equipment_once', {
      p_org: 'shop', p_key: 'key', p_body: { equipmentId: 'eq', version: 'v1', patch: { location: 'Garage' } },
    });
    expect((await save()).error).toContain('Equipment changed');
  });

  it('W1 rejects a concurrent machine edit on the final update', async () => {
    const query = chain();
    query.maybeSingle.mockResolvedValue({ data: null, error: null });
    const result = await EquipmentService.update('shop', 'eq', { name: 'stale' }, 'v0');
    expect(result.success).toBe(false);
    expect(query.eq).toHaveBeenCalledWith('updated_at', 'v0');
  });

  it('W1 re-reads once after a lost race and only reapplies a still-disjoint edit', async () => {
    const query = chain();
    const save = () => syncWorkOrderOfflineUpdate('shop', 'job', { title: 'offline' }, {
      serverUpdatedAt: 'v0', changedFields: ['title'], serverSnapshot: { title: 'original' },
    });
    const baseline = { updated_at: 'v1', title: 'original' };
    query.single.mockResolvedValueOnce({ data: baseline })
      .mockResolvedValueOnce({ data: { updated_at: 'v2', title: 'dispatcher' } });
    stub.rpc.mockResolvedValue({ data: null });
    expect((await save()).conflict?.details).toContain('title');
    expect(stub.rpc).toHaveBeenCalledTimes(2);
    query.single.mockResolvedValueOnce({ data: baseline })
      .mockResolvedValueOnce({ data: { ...baseline, updated_at: 'v2', description: 'new' } });
    stub.rpc.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: null })
      .mockResolvedValueOnce({ data: { id: 'job', updated_at: 'v3', advance: false } });
    expect(await save()).toEqual({ success: true });
    expect(stub.rpc.mock.calls.at(-1)?.[1].p_merge).toEqual({ version: 'v2', patch: { title: 'offline' } });
  });

  it('W1 guards a disjoint merge against another edit between the read and the write', async () => {
    const query = chain();
    query.single.mockResolvedValue({ data: { updated_at: 'v1', title: 'different', description: 'original' } });
    const save = () => syncWorkOrderOfflineUpdate('shop','job', { description: 'replacement' }, {
      serverUpdatedAt: 'v0', changedFields: ['description'], serverSnapshot: { description: 'original' },
    });
    stub.rpc.mockResolvedValue({ data: null });
    expect((await save()).success).toBe(false);
    expect(stub.rpc.mock.calls.at(-1)?.[1].p_merge).toEqual({ version: 'v1', patch: { description: 'replacement' } });
    stub.rpc.mockResolvedValueOnce({ data: null })
      .mockResolvedValueOnce({ data: { id: 'job', updated_at: 'v2', advance: false } });
    expect(await save()).toEqual({ success: true });
    expect(stub.rpc.mock.calls.at(-1)?.[1].p_key).toBe(stub.rpc.mock.calls.at(-2)?.[1].p_key);
  });
});
