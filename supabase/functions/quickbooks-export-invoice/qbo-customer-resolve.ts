import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import type { TeamCustomerMapping } from "./qbo-tax-status.ts";

export async function resolveTeamCustomerMapping(
  supabaseClient: SupabaseClient,
  logStep: (step: string, details?: Record<string, unknown>) => void,
  params: {
    workOrderId: string;
    equipmentTeamId: string;
    organizationId: string;
  },
): Promise<TeamCustomerMapping | null> {
  const { data: teamRow, error: teamError } = await supabaseClient
    .from('teams')
    .select('customer_id')
    .eq('id', params.equipmentTeamId)
    .eq('organization_id', params.organizationId)
    .single();

  if (teamError) {
    logStep('Error resolving team for QB customer', {
      work_order_id: params.workOrderId,
      equipmentTeamId: params.equipmentTeamId,
      organization_id: params.organizationId,
      error: teamError.message,
      code: teamError.code,
    });
  }

  // An old team mapping may outlive an unlink. Never invoice it implicitly.
  if (teamError || !teamRow?.customer_id) return null;
  const { data: customer, error } = await supabaseClient
    .from('customers')
    .select('id, quickbooks_customer_id, name, is_tax_exempt, quickbooks_tax_status_synced_at')
    .eq('id', teamRow.customer_id)
    .eq('organization_id', params.organizationId)
    .single();

  if (error || !customer?.quickbooks_customer_id) return null;
  return {
    quickbooks_customer_id: customer.quickbooks_customer_id,
    display_name: customer.name ?? 'Unknown',
    customer_account_id: customer.id,
    cached_is_tax_exempt: customer.is_tax_exempt ?? null,
    tax_status_synced_at: customer.quickbooks_tax_status_synced_at ?? null,
  };
}
