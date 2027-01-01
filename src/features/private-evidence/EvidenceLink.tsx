import { useQuery } from '@tanstack/react-query';
import { FileLock2, Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { isShopAdmin } from '@/components/settings/settingsRoutes';
import { supabase } from '@/integrations/supabase/client';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { keys, live, overview } from './api';
import { InlineDocument } from './InlineDocument';
import { pathFor, track, type Context } from './model';

function ReviewSummary({ org, context }: { org: string; context: Context }) {
  const { timeZone } = useFormatTimestamp();
  const { data, isError } = useQuery({
    ...live, queryKey: [...keys(org), 'overview', context], queryFn: () => overview(org, context),
  });
  if (isError) return <span>Document status unavailable</span>;
  if (!data?.length) return null;
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date());
  const attention = data.filter(doc => track(doc, today).group === 'Needs action').length;
  const linked = data.filter(doc => doc.linked).length;
  return (
    <div data-clarity-mask="true" className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
      {data.some(doc => doc.revoked) && <strong className="text-destructive">Linked verification revoked</strong>}
      {!!attention && <strong>{attention} awaiting action</strong>}
      {!!linked && <span>{linked} linked</span>}
      {!attention && !linked && <span>{data.length} related</span>}
    </div>
  );
}

export function EvidenceLink({ org, context }: { org: string; context?: Context }) {
  const { currentOrganization } = useOrganization();
  const active = !!currentOrganization && currentOrganization.id === org &&
    currentOrganization.userStatus === 'active' && !currentOrganization.isSupportAccess;
  const manage = active && isShopAdmin(currentOrganization) &&
    (context?.subject !== 'paper' || currentOrganization?.userRole === 'owner');
  const notice = useQuery({
    queryKey: ['evidence-notice', org, context?.subject, context?.subjectId],
    enabled: active && (context?.subject === 'equipment' || context?.subject === 'ticket'),
    gcTime: 0, retry: false,
    queryFn: async () => {
      if (!context) return false;
      const { data, error } = await supabase.from('evidence_notices').select('subject_id')
        .eq('organization_id', org).eq('subject', context.subject).eq('subject_id', context.subjectId).maybeSingle();
      if (error) throw error;
      return !!data;
    },
  });
  if (!active || (!manage && !notice.data)) return null;
  return (
    <div className="my-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-4 py-3 text-sm">
      {notice.data && (
        <p className="flex items-start gap-2 font-medium" role="status">
          <Info className="mt-0.5 size-4 shrink-0" />Office review requested. {manage
            ? 'Open private documents to review the file and clear the notice.'
            : 'Check with your shop administrator.'}
        </p>
      )}
      {manage && context && <ReviewSummary org={org} context={context} />}
      {manage && context && <InlineDocument org={org} context={context} name="Private document"
        link={['equipment','paper','ticket'].includes(context.subject)} />}
      {manage && (
        <Link to={pathFor(context)} className="inline-flex items-center gap-2 font-medium text-primary hover:underline">
          <FileLock2 className="size-4" />{context ? 'View private documents' : 'Private documents'}
        </Link>
      )}
    </div>
  );
}
