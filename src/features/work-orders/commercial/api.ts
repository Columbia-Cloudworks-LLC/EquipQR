import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import type { Database, Json } from '@/integrations/supabase/types';
import { approvalSchema } from './approval';
import { tierSchema } from './pricing';

const estimate = z.object({
  shop: z.string(), revision: z.number(), scope: z.string(), total: z.number(),
  lines: z.array(z.object({ description: z.string(), quantity: z.number(), cents: z.number() })),
  state: z.enum(['pending', 'withdrawn', 'expired', 'approved', 'declined']),
  issuedAt: z.string(), expiresAt: z.string(), decidedAt: z.string().nullable(), signer: z.string().nullable(),
});
const core = z.object({
  id: z.string(), part: z.string(), vendor: z.string(), cents: z.number(), due: z.string(),
  stage: z.number().int().min(0).max(3), changedAt: z.string(), ticket: z.string(), title: z.string(),
});
const desk = z.object({
  approval: approvalSchema.nullish(),
  estimates: z.array(estimate), cores: z.array(core), tiers: z.array(tierSchema), locked: z.boolean(),
});
export type Core = z.infer<typeof core>;
export type Estimate = z.infer<typeof estimate>;
type Action = 'resolve_scope' | 'issue' | 'withdraw' | 'core' | 'save_pricing';
export type Change = { action: Action; params: Json; ticket?: string };
const key = (org: string) => ['repair-desk', org] as const;
const tierKey = (org: string) => ['parts-pricing', org] as const;

async function repairs(org: string, action: Action | 'pricing' | 'order' | 'desk', ticket?: string, params?: Json) {
  const { data, error } = await supabase.rpc('manage_repairs', {
    p_action: action, p_org: org, p_ticket: ticket, p_params: params,
  });
  if (error) throw error;
  return data;
}

export function pricingQuery(org: string) {
  return {
    queryKey: tierKey(org), retry: 1,
    queryFn: async () => z.array(tierSchema).parse(await repairs(org, 'pricing')),
  };
}

export function usePricing(org?: string) {
  return useQuery({ ...pricingQuery(org ?? ''), enabled: Boolean(org) });
}

export function useRepairs(org: string, ticket?: string, costVersion?: string) {
  const client = useQueryClient();
  const queryKey = [...key(org), ticket ?? 'desk', ...(costVersion ? [costVersion] : [])];
  const query = useQuery({
    queryKey, gcTime: 0, retry: 1, refetchInterval: 60000,
    queryFn: async () => desk.parse(await repairs(org, ticket ? 'order' : 'desk', ticket)),
  });
  const mutation = useMutation({
    gcTime: 0, networkMode: 'always',
    mutationFn: async ({ action, params, ticket: target }: Change) => {
      if (!navigator.onLine) throw new Error('Connect to make changes.');
      const raw = await repairs(org, action, target ?? ticket, params);
      // Never put the bearer secret into the saved work order query.
      const updated = desk.parse(raw);
      const { token } = z.object({ token: z.string().nullable() }).parse(raw);
      return { updated, token };
    },
    onSuccess: ({ updated }, change) => {
      if (!change.ticket || ticket) client.setQueryData(queryKey, updated);
      if (change.action === 'save_pricing') client.setQueryData(tierKey(org), updated.tiers);
    },
    onSettled: () => { void client.invalidateQueries({ queryKey: key(org) }); },
  });
  return { query, mutation };
}

export async function reviewEstimate(args: Database['public']['Functions']['review_estimate']['Args']) {
  const { data, error } = await supabase.rpc('review_estimate', args);
  if (error) throw error;
  return data ? estimate.parse(data) : null;
}
