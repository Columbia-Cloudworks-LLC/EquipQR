import { useQuery } from '@tanstack/react-query';
import { hasAccess } from './api';

export function usePaperworkAccess(org?: string, user?: string) {
  return useQuery({
    queryKey: ['finished-paperwork-access', org, user],
    enabled: Boolean(user && org),
    queryFn: () => (org && user ? hasAccess(org) : false),
    staleTime: 30_000,
    retry: false,
  });
}
