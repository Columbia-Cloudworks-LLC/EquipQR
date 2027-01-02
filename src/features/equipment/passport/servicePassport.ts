import { formatDateTime } from '@/utils/dateFormatter';
import { defaultUserSettings } from '@/types/settings';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

const chapter = z.object({
  make: z.string(),
  model: z.string(),
  serialEnding: z.string().length(4),
  since: z.string(),
  until: z.string(),
  startHours: z.number().nullable(),
  endHours: z.number().nullable(),
  shop: z.string().nullable(),
  events: z.array(z.object({
    date: z.string(),
    category: z.enum(['Preventive maintenance', 'Service']),
    pmCompleted: z.boolean(),
    inspection: z.object({
      '1': z.number().int().positive(), '2': z.number().int().positive(), '3': z.number().int().positive(),
      '4': z.number().int().positive(), '5': z.number().int().positive(), '6': z.number().int().positive(),
    }).partial().nullish(),
    hours: z.number().nullable(),
    parts: z.array(z.string()),
  })),
});

const resolution = z.discriminatedUnion('state', [
  z.object({ state: z.enum(['private', 'locked', 'invalid', 'limited']) }),
  z.object({ state: z.literal('tracked'), equipmentId: z.string(), organizationId: z.string() }),
  z.object({
    state: z.literal('verified'),
    claimable: z.boolean(),
    proof: z.string().nullable(),
    chapters: z.array(chapter).min(1),
  }),
]);

const status = z.object({
  state: z.enum(['active', 'scheduled', 'archived']),
  since: z.string().optional(),
  trade: z.enum(['inventory', 'draft', 'stock', 'selling', 'sold', 'released']).nullish(),
  due: z.string().nullable().optional(),
  claimed: z.boolean().optional(),
  badge: z.boolean().optional(),
  inspection: z.boolean().nullish(),
  customer: z.boolean().optional(),
  chapters: z.array(chapter).default([]),
});

export type Chapter = z.infer<typeof chapter>;
export type Resolution = z.infer<typeof resolution>;
export type TagStatus = z.infer<typeof status>;
type ManageArgs = Database['public']['Functions']['manage_service_tag']['Args'];

export async function resolveTag(tag: string, history: boolean, suffix?: string) {
  const { data, error } = await supabase.rpc('resolve_service_tag', {
    p_tag: tag, p_history: history, p_suffix: suffix,
  });
  if (error) throw error;
  return resolution.parse(data);
}

export async function manageTag(args: ManageArgs) {
  const { data, error } = await supabase.rpc('manage_service_tag', args);
  if (error) throw error;
  return status.parse(data);
}

export async function requestAccess(tag: string, role: 'viewer' | 'requestor') {
  const { error } = await supabase.rpc('request_equipment_access', { p_tag: tag, p_role: role });
  if (error) throw error;
}

export async function claimTag(tag: string, org: string, proof: string, accepted: boolean) {
  const { data, error } = await supabase.rpc('claim_service_tag', {
    p_tag: tag, p_org: org, p_proof: proof, p_accepted: accepted,
  });
  if (error || !data) throw new Error('Unable to claim this tag');
  return data;
}

export function displayTime(value: string) {
  return formatDateTime(value, { ...defaultUserSettings, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

export function localInputTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function hourLabel(value: number | null) {
  return value == null ? 'Hours unavailable' : value.toLocaleString() + ' h';
}
