import { formatDate, formatDateTime } from '@/utils/dateFormatter';
import { defaultUserSettings } from '@/types/settings';
import { money, lineTotal } from './pricing';
import type { Estimate } from './api';
import { Badge } from '@/components/ui/badge';

export function QuoteStatus({ estimate }: { estimate: Estimate }) {
  return <Badge variant={estimate.state === 'approved' ? 'default' : 'secondary'} className="capitalize">{estimate.state}</Badge>;
}

export function QuoteDetails({ estimate }: { estimate: Estimate }) {
  const local = { ...defaultUserSettings, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  return (
    <div className="min-w-0 space-y-4 text-sm [overflow-wrap:anywhere]">
      <div className="whitespace-pre-wrap">{estimate.scope}</div>
      <div className="divide-y border-y">
        {estimate.lines.map((line, index) => (
          <div key={index} className="flex items-center justify-between gap-4 py-2">
            <div>
              <p className="font-medium">{line.description}</p>
              <p className="text-muted-foreground">{line.quantity} × {money(line.cents)}</p>
            </div>
            <span className="shrink-0 tabular-nums">{money(lineTotal(line))}</span>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 py-3 text-base font-semibold">
          <span>Estimate total</span><span className="tabular-nums">{money(estimate.total)}</span>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {estimate.decidedAt ? (
          <>{estimate.state === 'approved' ? 'Approved' : 'Declined'} by <strong>{estimate.signer}</strong> · {formatDateTime(estimate.decidedAt, local)}</>
        ) : (
          <>Issued {formatDate(estimate.issuedAt, local)}
            {estimate.state === 'pending' && ' · Expires ' + formatDateTime(estimate.expiresAt, local)}</>
        )}
      </p>
    </div>
  );
}
