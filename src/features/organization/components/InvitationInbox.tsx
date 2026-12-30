import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { LoadError } from '@/components/common/LoadError';
import { supabase } from '@/integrations/supabase/client';

export function InvitationInbox({ userId }: { userId: string }) {
  const { formatDate } = useFormatTimestamp();
  const inbox = useQuery({
    queryKey: ['my-invitations', userId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_invitations_atomic', {
        user_uuid: userId, org_id: null,
      });
      if (error) throw error;
      return data;
    },
    refetchOnWindowFocus: 'always',
    refetchInterval: 60_000,
    gcTime: 0,
  });

  if (inbox.isError) return <LoadError label="your invitations" retry={inbox.refetch} />;
  if (!inbox.data?.length) return null;

  return (
    <section aria-label="Organization invitations" className="rounded-lg border bg-card px-4 py-3">
      <h2 className="font-semibold">Organization invitations</h2>
      <ul className="divide-y">
        {inbox.data.map(invite => (
          <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="break-words font-medium">{invite.organization_name}</p>
              <p className="text-sm text-muted-foreground">
                {invite.role === 'admin' ? 'Admin' : 'Member'} · Expires {formatDate(invite.expires_at)}
              </p>
            </div>
            <Button asChild size="sm">
              <Link to={`/invitation/pending?organization=${invite.organization_id}`}
                aria-label={`Review invitation to ${invite.organization_name}`}>Review invitation</Link>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
