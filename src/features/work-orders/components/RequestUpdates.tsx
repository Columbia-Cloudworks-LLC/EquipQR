import { currentWorkPlan, startReviewAt } from '../utils/workPlan';
import { usePlanClock } from '../hooks/usePlanClock';
import { VisitSummary } from './VisitSummary';
import { useState } from 'react';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { CheckCircle2, ChevronDown, ClipboardList, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useRequestUpdates, type ShopUpdate } from '../hooks/useRequestUpdates';
import type { WorkOrder } from '../types/workOrder';
import { isPmRequest } from '../utils/pmRequest';

const labels: Record<ShopUpdate, string> = {
  scheduled: 'Work scheduled',
  in_shop: 'In-shop work',
  part_ordered: 'Part ordered',
  waiting_for_part: 'Waiting for a part',
  parts_received: 'Parts received',
};

function eventName(name: string) {
  switch (name) {
    case 'accepted': return 'Accepted';
    case 'viewed': return 'Opened by the shop';
    case 'scheduled': case 'in_shop': case 'part_ordered': case 'waiting_for_part': case 'parts_received': return labels[name];
    default: return 'Shop update';
  }
}

interface Props {
  order: WorkOrder;
  userId: string;
  staff: boolean;
  locked: boolean;
}

export default function RequestUpdates({ order, userId, staff, locked }: Props) {
  const { formatDateTime, timeZone } = useFormatTimestamp();
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState<ShopUpdate | null>(null);
  const [appointment, setAppointment] = useState('');
  const active = !locked && order.status !== 'completed' && order.status !== 'cancelled';
  const awaitingAcceptance = order.status === 'submitted';
  const canShare = staff && active && !awaitingAcceptance;
  const { updates, share, online, viewFailed, retryView } = useRequestUpdates(
    order.organization_id, order.id, userId, staff && active && userId !== order.created_by,
  );
  const plan = active && !order.is_historical && !updates.isError ? currentWorkPlan(updates.data) : undefined;
  const now = usePlanClock([{ status: order.status, is_historical: order.is_historical, visitPlan: plan }]);
  const reviewAt = startReviewAt(order, plan);
  const latestParts = updates.data?.find(({ milestone }) =>
    milestone === 'part_ordered' || milestone === 'waiting_for_part' || milestone === 'parts_received',
  );
  const awaitingParts = latestParts && latestParts.milestone !== 'parts_received';
  const events = (updates.data ?? []).map(entry => ({
    id: entry.id,
    when: entry.created_at,
    label: entry.scheduled_for
      ? 'Work scheduled for ' + formatDateTime(entry.scheduled_for)
      : eventName(entry.milestone),
  }));
  events.push({ id: 'submitted', when: order.created_date, label: 'Request received' });
  const accepted = updates.data?.some(entry => entry.milestone === 'accepted');
  if (order.acceptance_date && !accepted) {
    events.push({ id: 'accepted', when: order.acceptance_date, label: 'Accepted' });
  }
  // Preserve the database's sub-millisecond order as we insert the synthetic
  // received and accepted events. Equal timestamps use the same UUID tie-break.
  events.sort((a, b) => a.when === b.when ? b.id.localeCompare(a.id) : Date.parse(b.when) - Date.parse(a.when));

  const when = choice === 'scheduled' && appointment ? fromZonedTime(appointment, timeZone) : null;
  const validTime = when && when.getTime() > Date.now() &&
    formatInTimeZone(when, timeZone, "yyyy-MM-dd'T'HH:mm") === appointment;
  const ready = canShare && online && choice && (choice !== 'scheduled' || validTime) &&
    (choice !== 'parts_received' || awaitingParts) && !share.isPending;
  const submit = () => {
    if (!ready || !choice) return;
    share.mutate({ milestone: choice, scheduledFor: when?.toISOString() }, {
      onSuccess: (added) => {
        toast.success(added ? 'Update saved on this work order' : 'This update was already saved');
        setChoice(null);
        setAppointment('');
        setEditing(false);
      },
    });
  };

  return (
    <section aria-label="Request updates" className="min-w-0 space-y-3 rounded-lg border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <ClipboardList aria-hidden className="size-4 text-primary" /> Request updates
        </h2>
        {canShare && (
          <Button type="button" variant="outline" size="sm" aria-expanded={editing}
            onClick={() => setEditing(!editing)} disabled={share.isPending || !online}>
            {editing ? 'Cancel' : 'Post shop update'}
          </Button>
        )}
      </div>
      {plan && <VisitSummary plan={plan} noStart={reviewAt !== undefined && reviewAt <= now} />}
      {isPmRequest(order.title) && !order.has_pm && active && (
        <p className="rounded bg-warning/10 p-2">
          {staff ? 'PM requested. Confirm the service interval and add the right checklist before work starts.'
            : 'Preventive maintenance requested. The shop still needs to choose a checklist.'}
        </p>
      )}
      {canShare && !editing && (awaitingParts || order.status === 'on_hold') && (
        <p className="text-muted-foreground">
          {awaitingParts && 'When all the parts arrive, post Parts received. '}
          {order.status === 'on_hold' && 'The job stays on hold until the shop changes its status.'}
        </p>
      )}
      {canShare && editing && (
        <div className="space-y-3 rounded-md bg-muted/50 p-3">
          <p>{userId === order.created_by ? 'Record a plan for this job.' : 'Share a confirmed update with the requestor.'}
            {' '}This leaves the job status and due date unchanged.</p>
          <div role="group" aria-label="Shop update" className="flex flex-wrap gap-2">
            {(Object.keys(labels) as ShopUpdate[]).filter(value => value !== 'parts_received' || awaitingParts).map(value => (
              <Button type="button" key={value} size="sm" disabled={share.isPending}
                variant={choice === value ? 'default' : 'outline'} aria-pressed={choice === value}
                onClick={() => { setChoice(value); share.reset(); }}>
                {labels[value]}
              </Button>
            ))}
          </div>
          {choice === 'in_shop' && (
            <p>No visit needed. This replaces any planned visit and keeps the earlier update in the history.</p>
          )}
          {choice === 'parts_received' && (
            <p>{awaitingParts
              ? 'Share this when all expected parts have arrived. This clears the parts follow-up. Resume a held job separately.'
              : 'The parts update changed. Check the latest update before continuing.'}</p>
          )}
          {choice === 'scheduled' && (
            <div className="min-w-0 space-y-2">
              <Label htmlFor="visit-time">Scheduled start ({timeZone})</Label>
              <Input id="visit-time" type="datetime-local" className="min-w-0 max-w-full bg-background"
                disabled={share.isPending} value={appointment} onChange={e => setAppointment(e.target.value)} />
              {appointment && !validTime && <p role="alert">Choose a future date and time in {timeZone}.</p>}
            </div>
          )}
          {share.isError && <p role="alert">Update could not be confirmed. Refresh this order and try again.</p>}
          <Button type="button" disabled={!ready} onClick={submit}>
            <Send aria-hidden className="mr-2 size-4" />{share.isPending ? 'Posting…' : 'Share update'}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <CheckCircle2 className="size-4 text-success" aria-hidden />
        <span className="font-medium">{events[0].label}</span>
        <time className="text-muted-foreground" dateTime={events[0].when}>{formatDateTime(events[0].when)}</time>
      </div>
      {events.length > 1 && (
        <details>
          <summary className="cursor-pointer list-none text-primary">
            <ChevronDown className="mr-1 inline size-4" aria-hidden />Earlier updates ({events.length - 1})
          </summary>
          <ol className="mt-2 space-y-1 border-l pl-3">
            {events.slice(1).map(entry => (
              <li key={entry.id} className="flex flex-wrap justify-between gap-x-2">
                <span>{entry.label}</span>
                <time className="text-muted-foreground" dateTime={entry.when}>{formatDateTime(entry.when)}</time>
              </li>
            ))}
          </ol>
        </details>
      )}
      <p className="text-xs text-muted-foreground">
        {active && awaitingAcceptance && (staff
          ? 'This request needs acceptance before you can share a schedule or parts update. If Accept is unavailable, ask a shop owner or admin to accept it. '
          : 'Waiting for the shop to accept this job. ')}
        Times shown in {timeZone}. A due date is a deadline. Scheduled visits appear here.
      </p>
      {!online ? <p role="status">Reconnect to check for new updates.</p>
        : updates.isError ? (
          <p role="alert">Couldn’t refresh shop updates. <button type="button" className="underline" onClick={() => void updates.refetch()}>Retry</button></p>
        ) : viewFailed ? (
          <p role="alert">Couldn’t confirm your view. <button type="button" className="underline" onClick={retryView}>Retry</button></p>
        ) : null}
    </section>
  );
}
