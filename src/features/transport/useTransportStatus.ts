import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { transportQuery, transportStatus } from './api';

export function useTransportStatus(org?: string, equipment?: string) {
  const { user } = useAuth();
  return useQuery({ ...transportQuery, queryKey: ['transport-status', org, user?.id, equipment],
    enabled: !!(user?.id && org && equipment), queryFn: () => transportStatus(org!, equipment!),
  }).data?.stage;
}
