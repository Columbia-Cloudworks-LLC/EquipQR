import { logger } from '@/utils/logger';
import { supabase } from '@/integrations/supabase/client';
import { verifyInventoryItemInOrganization } from '@/features/inventory/services/inventoryItemAccess';
import type { Equipment } from '@/features/equipment/services/EquipmentService';

async function assertEquipmentInOrganization(
  organizationId: string,
  equipmentId: string,
): Promise<void> {
  const { data: equipment, error: equipmentError } = await supabase
    .from('equipment')
    .select('id')
    .eq('id', equipmentId)
    .eq('organization_id', organizationId)
    .single();

  if (equipmentError || !equipment) {
    throw new Error('Equipment not found or access denied');
  }
}

async function assertInventoryEquipmentLinkScope(
  organizationId: string,
  itemId: string,
  equipmentId: string,
): Promise<void> {
  await assertEquipmentInOrganization(organizationId, equipmentId);
  await verifyInventoryItemInOrganization(organizationId, itemId);
}

// ============================================
// Get Compatible Equipment for Item
// ============================================

export const getCompatibleEquipmentForItem = async (
  organizationId: string,
  itemId: string
): Promise<Equipment[]> => {
  try {
    await verifyInventoryItemInOrganization(organizationId, itemId);

    const { data, error } = await supabase
      .from('equipment_part_compatibility')
      .select(`
        equipment_id,
        equipment:equipment_id(
          id,
          name,
          organization_id
        )
      `)
      .eq('inventory_item_id', itemId)
      .eq('equipment.organization_id', organizationId);

    if (error) throw error;

    const equipment = (data || [])
      .map((row: { equipment: unknown }) => row.equipment)
      .filter(Boolean) as Equipment[];

    return equipment;
  } catch (error) {
    logger.error('Error fetching compatible equipment for item:', error);
    throw error;
  }
};

// ============================================
// Link/Unlink Items to Equipment
// ============================================

export const unlinkItemFromEquipment = async (
  organizationId: string,
  itemId: string,
  equipmentId: string
): Promise<void> => {
  try {
    await assertInventoryEquipmentLinkScope(organizationId, itemId, equipmentId);

    // Delete compatibility link
    const { error } = await supabase
      .from('equipment_part_compatibility')
      .delete()
      .eq('equipment_id', equipmentId)
      .eq('inventory_item_id', itemId);

    if (error) throw error;
  } catch (error) {
    logger.error('Error unlinking item from equipment:', error);
    throw error;
  }
};

// ============================================
// Bulk Link Equipment to Item
// ============================================

export const bulkLinkEquipmentToItem = async (
  organizationId: string,
  itemId: string,
  equipmentIds: string[],
  originalIds: string[],
): Promise<{ added: number; removed: number }> => {
  try {
    await verifyInventoryItemInOrganization(organizationId, itemId);

    // Only modify links the user changed. Preserve links outside their view
    // and associations made by another operator while the dialog was open.
    const previous = new Set(originalIds);
    const selected = new Set(equipmentIds);
    const toAdd = [...selected].filter(id => !previous.has(id));
    const toRemove = [...previous].filter(id => !selected.has(id));
    let added = 0;
    let removed = 0;

    if (toAdd.length) {
      const { data, error } = await supabase.from('equipment').select('id')
        .eq('organization_id', organizationId).in('id', toAdd);
      if (error) throw error;
      if (data?.length !== toAdd.length) throw new Error('Equipment not found or access denied');

      // An insert failure must leave all original associations intact.
      const insert = await supabase.from('equipment_part_compatibility').insert(
        toAdd.map(equipment_id => ({ equipment_id, inventory_item_id: itemId })),
        { count: 'exact' },
      );
      if (insert.error) throw insert.error;
      if (insert.count !== toAdd.length) throw new Error('Could not confirm the new links. Reopen the list to check.');
      added = insert.count;
    }

    if (toRemove.length) {
      const deletion = await supabase.from('equipment_part_compatibility')
        .delete({ count: 'exact' })
        .eq('inventory_item_id', itemId)
        .in('equipment_id', toRemove);
      if (deletion.error || deletion.count !== toRemove.length) {
        throw new Error(added
          ? 'New links were saved. Some removals could not be confirmed. Reopen the list to check.'
          : 'Some removals could not be confirmed. Reopen the list to check.');
      }
      removed = deletion.count;
    }

    return { added, removed };
  } catch (error) {
    logger.error('Error bulk linking equipment to item:', error);
    throw error;
  }
};
