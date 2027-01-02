import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { financeRows, financeUnits, financeRecord, type LedgerAction } from './model';

export const privateQuery = { gcTime: 0, staleTime: 0, retry: false } as const;
type Params = Record<string, Json | undefined>;
async function financing(org: string, action: string, params: Params) {
  const { data, error } = await supabase.rpc('equipment_financing', { p_org: org, p_action: action, p_params: params });
  if (error) {
    if (error.code === 'P0001') throw new Error(error.message);
    if (error.code === '23505') throw new Error('A record with this reference already exists. Refresh the register.');
    throw new Error('Unable to confirm this record. Check access and refresh.');
  }
  return data;
}
export async function accounts(org: string, equipment?: string) {
  return financeRows.parse(await financing(org, 'list', { equipment }));
}
export async function financeChoices(org: string, search: string, equipment?: string) {
  return financeUnits.parse(await financing(org, 'units', { search, equipment }));
}
export async function recordRequest(org: string, action: LedgerAction | 'create' | 'open', params: Params) {
  return financeRecord.parse(await financing(org, action, params));
}
