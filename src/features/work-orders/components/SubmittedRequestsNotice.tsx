import { useId } from 'react';
import { Link } from 'react-router-dom';
import { Inbox } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { useSubmittedRequests } from '../hooks/useSubmittedRequests';

type Props = {
  summary: NonNullable<ReturnType<typeof useSubmittedRequests>['summary']>;
  heading?: string;
  description: string;
  action: string;
} & ({ onReview: () => void; to?: never } | { to: string; onReview?: never });

export function SubmittedRequestsNotice({ summary, heading, description, action, onReview, to }: Props) {
  const id = useId();
  const { counts } = summary;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card px-3 py-2 text-sm">
      <Inbox aria-hidden className="size-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1 basis-44" id={id}>
        {heading && <p className="text-xs text-muted-foreground">{heading}</p>}
        <p role="status" className="font-semibold">
          {counts
            ? <>{counts.total} submitted {counts.total === 1 ? 'request' : 'requests'}
              <span> · {counts.pm !== undefined && <>{counts.pm} </>}
                <abbr className="no-underline" title="Preventive maintenance" aria-label="preventive maintenance">PM</abbr>
                {counts.pm === undefined && ' count unavailable'}</span></>
            : 'Could not count submitted requests.'}
        </p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Button asChild={to !== undefined} type={to === undefined ? 'button' : undefined}
        variant="outline" className="min-h-11" aria-describedby={id} onClick={onReview}>
        {to === undefined ? action : <Link to={to}>{action}</Link>}
      </Button>
    </div>
  );
}
