import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { boardSchema, transportDetail, holdSchema, sourcesSchema, type Filter, type TripAction } from './model';

export const transportQuery = { staleTime: 0, gcTime: 0, retry: false } as const;
type Params = Record<string, Json | undefined>;

async function request(org: string, action: string, params: Params) {
  const { data, error } = await supabase.rpc('equipment_transport', { p_org: org, p_action: action, p_params: params });
  if (error) {
    if (error.code === 'P0001') throw new Error(error.message);
    if (error.code === '23505') throw new Error('This load is already booked. Refresh the board.');
    throw new Error('Could not confirm this trip. Check access and refresh the source record.');
  }
  return data;
}

export async function loadBoard(org: string, filter: Filter) {
  return boardSchema.parse(await request(org, 'list', filter));
}
export async function tripOptions(org: string, filter: Filter, leg: string, search: string) {
  return sourcesSchema.parse(await request(org, 'sources', { ...filter, leg: leg || undefined, search }));
}
export async function transportStatus(org: string, equipment: string) {
  return holdSchema.parse(await request(org, 'status', { equipment }));
}
export async function tripRequest(org: string, action: TripAction | 'save' | 'create' | 'open', params: Params) {
  return transportDetail.parse(await request(org, action, params));
}
