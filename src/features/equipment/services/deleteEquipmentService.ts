
import { supabase } from '@/integrations/supabase/client';


export interface EquipmentDeletionImpact {
  workOrders: number;
  pmCount: number;
  equipmentNoteImages: number;
  workOrderImages: number;
}

export const getEquipmentDeletionImpact = async (equipmentId: string): Promise<EquipmentDeletionImpact> => {
  const { data, error } = await supabase.rpc('equipment_delete_impact', { p_equipment: equipmentId });
  if (error) throw error;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Equipment unavailable');
  return {
    workOrders: Number(data.workOrders), pmCount: Number(data.pmCount),
    equipmentNoteImages: Number(data.equipmentNoteImages), workOrderImages: Number(data.workOrderImages),
  };
};

export const deleteEquipmentCascade = async (equipmentId: string, orgId: string): Promise<void> => {
  const { error } = await supabase.rpc('delete_equipment_atomic', {
    p_org: orgId, p_equipment: equipmentId,
  });
  if (error) throw error;
};
