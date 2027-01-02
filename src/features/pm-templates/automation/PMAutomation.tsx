import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DraftDialog, type Mode } from './DraftDialog';
import { draftKey, manageDrafts, schedule, type Schedule } from './pmDrafts';

const holds: Record<string, string> = {
  template: 'Automatic drafts require a PM template with at least one item.',
  interval: 'Set an interval in the PM schedule to enable drafts.',
  changed: 'The assigned checklist changed. Confirm the new schedule to continue.',
  paused: 'Paused. Existing work orders stay open.',
  inactive: 'Automatic drafts are suspended while this machine is inactive.',
};

export function EquipmentAutomation({ org, id }: { org: string; id: string }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const { data: rule, isError, refetch } = useQuery({
    queryKey: [...draftKey(org), id],
    queryFn: async () => schedule.parse(await manageDrafts(org, 'status', id)),
    retry: false, gcTime: 0, refetchInterval: 15 * 60 * 1000,
  });
  if (isError) return <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry PM schedule check</Button>;
  if (!rule || (rule.hold === 'inactive' && !rule.configured)) return null;
  const canSave = !rule.hold || rule.hold === 'paused' || rule.hold === 'changed';
  const limits = [rule.dueDate, rule.dueHours != null ? rule.dueHours.toLocaleString() + ' h' : null].filter(Boolean);
  return (
    <section className="mt-4 space-y-3 rounded-lg border bg-card p-4 text-sm" aria-label="Automatic PM drafts">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <CalendarClock className="h-5 w-5" /> Automatic PM drafts
          </h2>
          {rule.hold ? <p className="text-muted-foreground">{holds[rule.hold]}</p> : (
            <p className="break-words text-muted-foreground">{rule.template} · Every {rule.intervalValue} {rule.intervalType}
              {!rule.configured && ' · Automatic drafts off'}</p>
          )}
          {rule.configured && !rule.hold && (
            <>
              <p>{rule.fromHistory ? 'Last service' : 'Starting point'} · {rule.lastDate}
                {rule.lastHours != null && ' · ' + rule.lastHours.toLocaleString() + ' h'}</p>
              <p className="font-medium">{rule.serviceDue ? 'Service due' : 'Next service'} · {limits.join(' or ') || 'Meter reading needed'}</p>
              {rule.lastHours == null && rule.dueDate && rule.extraValue && (
                <p>Add the missing service meter reading to resume the hour limit.</p>
              )}
              {rule.workOrderId && <Link className="inline-block underline" to={'/dashboard/work-orders/' + rule.workOrderId}>View existing PM work order</Link>}
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {rule.hold === 'template' && (
            <Button size="sm" variant="outline" asChild>
              <Link to={'/dashboard/equipment/' + id + '?tab=work-orders'}>PM Template in Work Orders</Link>
            </Button>
          )}
          {rule.draftId && <Button size="sm" onClick={() => setMode('submit')}>Review PM draft</Button>}
          {canSave && <Button variant="outline" size="sm" onClick={() => setMode('save')}>
            {rule.configured ? 'Edit automation' : 'Set up drafts'}
          </Button>}
          {rule.configured && (
            <>
              {canSave && rule.hold !== 'changed' && <Button size="sm" variant="outline" onClick={() => setMode(rule.paused ? 'resume' : 'pause')}>
                {rule.paused ? 'Resume drafts' : 'Pause drafts'}
              </Button>}
              <Button size="sm" variant="ghost" onClick={() => setMode('remove')}>Remove automation</Button>
            </>
          )}
        </div>
      </div>
      {mode && <DraftDialog org={org} rule={rule} mode={mode} close={() => setMode(null)} />}
    </section>
  );
}

export function DraftInbox({ org }: { org: string }) {
  const [selected, setSelected] = useState<Schedule | null>(null);
  const { data, isError, refetch } = useQuery({
    queryKey: [...draftKey(org), 'inbox'],
    queryFn: async () => schedule.array().parse(await manageDrafts(org, 'inbox')),
    retry: false, gcTime: 0, refetchInterval: 15 * 60 * 1000,
  });
  if (isError) return <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry PM draft check</Button>;
  if (!data?.length) return null;
  return (
    <section className="rounded-lg border border-warning/40 bg-warning/5 p-4" aria-label="PM drafts">
      <details open={data.length < 4}>
        <summary className="cursor-pointer font-semibold">
          <ClipboardCheck className="mr-2 inline h-5 w-5" />PM drafts ready for review ({data.length})
        </summary>
        <ul className="mt-2 divide-y">
          {data.map(rule => (
            <li key={rule.draftId} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <Link className="break-words font-medium hover:underline" to={'/dashboard/equipment/' + rule.equipmentId}>{rule.title}</Link>
                <p className="text-muted-foreground">{rule.description}</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setSelected(rule)}>Review PM draft</Button>
            </li>
          ))}
        </ul>
      </details>
      {selected && <DraftDialog org={org} rule={selected} mode="submit" close={() => setSelected(null)} />}
    </section>
  );
}
