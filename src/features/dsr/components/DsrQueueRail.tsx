import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { DsrQueueItem } from '@/features/dsr/api/dsrApi';

interface DsrQueueRailProps {
  requests: DsrQueueItem[];
  selectedRequestId?: string;
}

function getBadgeVariant(slaBucket?: string): 'default' | 'destructive' | 'secondary' | 'outline' {
  if (slaBucket === 'overdue') return 'destructive';
  if (slaBucket === 'due_soon') return 'secondary';
  return 'outline';
}

export function DsrQueueRail({ requests, selectedRequestId }: DsrQueueRailProps) {
  return (
    <Card className="h-full">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{selectedRequestId ? 'Current request' : 'Request queue'}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {requests.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No privacy requests.{' '}
            <Link className="text-primary underline" to="/do-not-sell-or-share">Open the public privacy form</Link>
          </p>
        )}
        {requests.map((request) => {
          const isSelected = request.id === selectedRequestId;
          const closed = request.status === 'completed' || request.status === 'denied';
          const dueDate = request.extended_due_at ?? request.due_at;
          return (
            <Link
              key={request.id}
              to={`/dashboard/dsr/${request.id}`}
              className={`block border-l-2 p-3 transition-colors ${
                isSelected ? 'border-primary bg-primary/5' : 'border-transparent hover:bg-muted/50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 wrap-anywhere text-sm font-medium">{request.requester_email}</span>
                {closed ? <Badge className="shrink-0 whitespace-nowrap" variant="outline">Closed</Badge> : <Badge className="shrink-0 whitespace-nowrap" variant={getBadgeVariant(request.sla_bucket)}>{(request.sla_bucket ?? 'timing unavailable').replaceAll('_', ' ')}</Badge>}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                <div>Type: {request.request_type.replaceAll('_', ' ')}</div>
                <div>Status: {request.status.replaceAll('_', ' ')}</div>
                {!closed && <div>Due: {new Date(dueDate).toLocaleDateString()}</div>}
              </div>
            </Link>
          );
        })}
      </CardContent>
    </Card>
  );
}
