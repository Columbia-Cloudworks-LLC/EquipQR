import { supabase } from '@/integrations/supabase/client';
import type { OfflineCharge } from './offlineQueueService';

/** Use the device's cost id on every attempt, including the first online write. */
export async function recordCharge(organizationId: string, charge: OfflineCharge['payload']) {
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
