import { ClipboardList } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { usePaperworkAccess } from './usePaperworkAccess';

export function PaperworkLink({ org }: { org: string }) {
  const { user } = useAuth();
  const { data, isError, refetch } = usePaperworkAccess(org, user?.id);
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
