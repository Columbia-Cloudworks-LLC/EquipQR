import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { statusSchema, registerSchema, unitsSchema, rentalSchema, type Action } from './model';

export const fresh = { gcTime: 0, staleTime: 0, retry: false } as const;
export const rentalKeys = (org: string, user: string) => ['rentals', org, user] as const;
type Params = Record<string, Json | undefined>;

async function rpc(org: string, action: string, params: Params) {
  const { data, error } = await supabase.rpc('equipment_rental', { p_org: org, p_action: action, p_params: params });
  if (error) {
    if (error.code === 'P0001') throw new Error(error.message);
    if (error.code === '23505') throw new Error('Another reservation exists. Refresh the register.');
    if (error.code === '42501') throw new Error('Check your access to this shop.');
    throw new Error('Could not confirm the rental. Check the dates and amounts, then refresh.');
  }
  return data;
}

export async function status(org: string, equipment: string) {
  return statusSchema.parse(await rpc(org, 'status', { equipment }));
}
export async function rentals(org: string, equipment?: string) {
  return registerSchema.parse(await rpc(org, 'list', { equipment }));
}
export async function available(org: string, search: string, equipment?: string) {
  return unitsSchema.parse(await rpc(org, 'units', { search, equipment }));
}
export async function manage(org: string, action: Action | 'create' | 'save' | 'open', params: Params) {
  return rentalSchema.parse(await rpc(org, action, params));
}
