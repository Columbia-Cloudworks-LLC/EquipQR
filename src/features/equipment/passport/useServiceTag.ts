import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { isOfflineEquipmentId } from '../hooks/useOfflineMergedEquipment';
import { manageTag } from './servicePassport';

export function useServiceTag(org: string | undefined, id: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['service-tag', user?.id, org, id],
    enabled: Boolean(user && org && id && !isOfflineEquipmentId(id)),
    queryFn: () => manageTag({ p_org: org ?? '', p_equipment: id ?? '' }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: query => {
      const due = query.state.data?.due;
      if (!due) return false;
      return Math.min(60000, Math.max(1500, Date.parse(due) - Date.now() + 250));
    },
  });
}
