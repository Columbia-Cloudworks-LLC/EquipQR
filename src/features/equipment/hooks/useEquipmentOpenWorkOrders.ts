import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

const openWork = z.object({
  items: z.array(z.object({
    id: z.string(), title: z.string(), has_pm: z.boolean(),
    status: z.enum(['submitted', 'accepted', 'assigned', 'in_progress', 'on_hold']),
    priority: z.enum(['low', 'medium', 'high']),
    flags: z.array(z.object({ title: z.string(), condition: z.number() })),
  })),
  faults: z.array(z.object({ title: z.string(), submitted_at: z.string() })),
});

export const equipmentOpenWorkOrdersKey = (organizationId: string, equipmentId: string) =>
  ['equipment', equipmentId, 'open-work-orders', organizationId] as const;

export function useEquipmentOpenWorkOrders(organizationId: string, equipmentId: string, exclude?: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...equipmentOpenWorkOrdersKey(organizationId, equipmentId), user?.id, exclude],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('machine_open_work', {
        p_org: organizationId, p_equipment: equipmentId, p_exclude: exclude,
      });
      if (error) throw error;
      return openWork.parse(data);
    },
    enabled: !!user && !!organizationId && !!equipmentId && !equipmentId.startsWith('offline-'),
    staleTime: 0,
    gcTime: 0,
    retry: 1,
  });
}
