import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { invalidateWorkOrderCaches } from '@/features/work-orders/utils/invalidateWorkOrderQueries';
import { toast } from 'sonner';

export const schedule = z.object({
  equipmentId: z.string(), equipmentName: z.string(), configured: z.boolean(), paused: z.boolean(),
  template: z.string().nullable(), templateId: z.string().nullable(), hold: z.string().nullable(),
  intervalType: z.enum(['days', 'hours']).nullable(), intervalValue: z.number().nullable(),
  extraValue: z.number().nullable(), lastDate: z.string(), lastHours: z.number().nullable(),
  lastPmId: z.string().nullable(), meterFromHistory: z.boolean(), serviceDue: z.boolean(),
  fromHistory: z.boolean(), dueDate: z.string().nullable(), dueHours: z.number().nullable(),
  meter: z.number().nullable(), workOrderId: z.string().nullable(), draftId: z.string().nullable(),
  title: z.string().nullable(), description: z.string().nullable(),
});

export type Schedule = z.infer<typeof schedule>;
type Change = { action: 'save' | 'submit' | 'pause' | 'resume' | 'remove'; params?: Json };
export const draftKey = (org: string) => ['pm-drafts', org] as const;

export async function manageDrafts(org: string, action: Change['action'] | 'inbox' | 'status', id?: string, params?: Json) {
  const { data, error } = await supabase.rpc('manage_pm_drafts', {
    p_org: org, p_action: action, p_equipment: id, p_params: params,
  });
  if (error) throw error;
  return data;
}

export function useDraftChange(org: string, id: string, onDone: () => void) {
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: async ({ action, params }: Change) => {
      const data = await manageDrafts(org, action, id, params);
      return action === 'submit' ? z.object({ workOrderId: z.string() }).parse(data).workOrderId : null;
    },
    onSuccess: (orderId, { action }) => {
      onDone();
      if (orderId) {
        invalidateWorkOrderCaches(client, org, orderId);
        toast.success('PM work order submitted');
        navigate('/dashboard/work-orders/' + orderId);
      } else {
        const messages = { save: 'Automatic PM drafts enabled', pause: 'Automatic PM drafts paused',
          resume: 'Automatic PM drafts resumed', remove: 'Automatic PM drafts removed', submit: 'Work order submitted' };
        toast.success(messages[action]);
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: draftKey(org) }),
  });
}
