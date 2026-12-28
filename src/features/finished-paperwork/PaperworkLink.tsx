import { ClipboardList } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { hasAccess } from './api';

export function PaperworkLink({ org }: { org: string }) {
  const { user } = useAuth();
  const { data, isError, refetch } = useQuery({
    queryKey: ['finished-paperwork-access', org, user?.id],
    enabled: Boolean(user?.id && org),
    queryFn: () => hasAccess(org),
    staleTime: 30_000,
    retry: false,
  });
  if (isError) return <Button variant="outline" onClick={() => void refetch()}>Retry paperwork access check</Button>;
  if (!data) return null;
  return (
    <Button variant="outline" asChild className="w-full justify-start sm:w-auto">
      <Link to="/dashboard/finished-paperwork">
        <ClipboardList aria-hidden="true" />
        Enter finished paperwork
      </Link>
    </Button>
  );
}
