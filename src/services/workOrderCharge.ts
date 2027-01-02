import { supabase } from '@/integrations/supabase/client';
import type { OfflineCharge } from './offlineQueueService';

/** Use the device's cost id on every attempt, including the first online write. */
export async function recordCharge(organizationId: string, charge: OfflineCharge['payload']) {
  if ('itemId' in charge) {
    const { data, error } = await supabase.rpc('record_part_use_once', {
      p_org: organizationId,
      p_params: {
        work: charge.workOrderId,
        request: charge.costId,
        item: charge.itemId,
        qty: charge.quantity,
        description: charge.description,
        price: charge.unitPriceCents,
        ...(charge.sources ? { sources: charge.sources } : {}),
      },
    });
    if (error) throw error;
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.saved !== true) {
      throw new Error('Missing part usage receipt');
    }
    return typeof data.previousRevision === 'string' && typeof data.savedRevision === 'string'
      ? { previousRevision: data.previousRevision, savedRevision: data.savedRevision } : undefined;
  }
  const { error } = await supabase.rpc('record_work_order_charge', {
    p_organization_id: organizationId,
    p_cost_id: charge.costId,
    p_work_order_id: charge.workOrderId,
    p_description: charge.description,
    p_quantity: charge.quantity,
    p_unit_price_cents: charge.unitPriceCents,
    p_item_id: undefined,
  });
  if (error) throw error;
}
