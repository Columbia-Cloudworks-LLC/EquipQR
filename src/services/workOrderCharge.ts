import { supabase } from '@/integrations/supabase/client';
import type { OfflineCharge } from './offlineQueueService';

/** Use the device's cost id on every attempt, including the first online write. */
export async function recordCharge(organizationId: string, charge: OfflineCharge['payload']) {
  if ('itemId' in charge && charge.sources) {
    const { error } = await supabase.rpc('receive_inventory', {
      p_org: organizationId,
      p_action: 'work_pick',
      p_params: {
        work: charge.workOrderId,
        request: charge.costId,
        item: charge.itemId,
        qty: charge.quantity,
        description: charge.description,
        price: charge.unitPriceCents,
        sources: charge.sources,
      },
    });
    if (error) throw error;
    return;
  }
  const { error } = await supabase.rpc('record_work_order_charge', {
    p_organization_id: organizationId,
    p_cost_id: charge.costId,
    p_work_order_id: charge.workOrderId,
    p_description: charge.description,
    p_quantity: charge.quantity,
    p_unit_price_cents: charge.unitPriceCents,
    p_item_id: 'itemId' in charge ? charge.itemId : undefined,
  });
  if (error) throw error;
}
