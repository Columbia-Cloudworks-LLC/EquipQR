import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { tradeDetail, tradeList, opened, type Operation } from './model';

type Params = Record<string, Json | undefined>;
export const fresh = { gcTime: 0, staleTime: 0, retry: false } as const;

async function request(org: string, op: string, params: Params) {
  const { data, error } = await supabase.rpc('equipment_trade', {
    p_org: org, p_action: op, p_params: params,
  });
  if (error) {
    if (error.code === '23505') throw Error('A record already exists. Refresh the register before trying again.');
    if (error.code === '42501') throw Error('An active owner or administrator must open this file.');
    if (error.code === 'P0001') throw Error(error.message);
    throw Error('Could not confirm the change. Refresh the file and check the dates and amounts.');
  }
  return data;
}

export async function register(org: string) {
  return tradeList.parse(await request(org, 'list', {}));
}
export async function openFile(org: string, id?: string, equipment?: string) {
  return opened.parse(await request(org, 'open', { id, equipment }));
}
export async function changeTrade(org: string, operation: Operation, params: Params) {
  return tradeDetail.parse(await request(org, operation, params));
}
