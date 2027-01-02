import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { fresh, status } from './api';

export function useRentalStatus(org?: string, equipment?: string) {
  const { user } = useAuth();
  return useQuery({
    ...fresh, queryKey: ['rental-status', org, user?.id, equipment], enabled: !!(org && user?.id && equipment),
    queryFn: () => status(org!, equipment!),
  }).data;
}
