import { useLayoutEffect, useId, useRef, useState } from 'react';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { isSingleUserShop } from '@/utils/singleUserShop';
import { FOLLOW_UP_PAGE_SIZE, type FollowUpRow, useWorkFollowUpQueue } from '../hooks/useWorkFollowUpQueue';
import { useWorkQueuePage } from '../hooks/useWorkQueuePage';
import { WorkQueuePanel } from './WorkQueuePanel';

type SaveCheck = ReturnType<typeof useWorkFollowUpQueue>['saveCheck'];
const localTime = "yyyy-MM-dd'T'HH:mm";

function partsLabel(state: FollowUpRow['parts_state']) {
  switch (state) {
    case 'waiting_for_part': return 'Waiting for a part';
    case 'part_ordered': return 'Part ordered';
    case 'parts_received': return 'Parts received';
    default: return null;
  }
}

function headline(total: number, due: number) {
  if (!due) return total === 1 ? '1 job · Check scheduled' : total + ' jobs · All checks scheduled';
  if (total === 1) return '1 job needs follow-up';
  return due + ' of ' + total + ' jobs ' + (due === 1 ? 'needs' : 'need') + ' follow-up';
}

function CheckEditor({ job, changed, saveCheck, close }: {
  job: FollowUpRow;
  changed: boolean;
  saveCheck: SaveCheck;
  close: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const { timeZone, formatDateTime } = useFormatTimestamp();
  const [value, setValue] = useState(() => job.next_check_at ? formatInTimeZone(job.next_check_at, timeZone, localTime) : '');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<'save' | 'remove' | 'expired' | null>(null);
  const when = value ? fromZonedTime(value, timeZone) : null;
  const valid = when && when.getTime() > Date.now() && formatInTimeZone(when, timeZone, localTime) === value;

  useLayoutEffect(() => { input.current?.focus(); }, []);

  async function submit(action: 'save' | 'remove') {
    if (saving || changed) return;
    const next = action === 'save' && valid && when.getTime() > Date.now() ? when.toISOString() : null;
    if (action === 'save' && !next) {
      // A valid time can pass between typing it and pressing Save.
      setFailed('expired');
      return;
    }
    setSaving(true);
    setFailed(null);
    try {
      await saveCheck(job, next);
      toast.success(next
        ? 'Next check saved for ' + job.equipment_name + ' · ' + formatDateTime(next) + ' (' + timeZone + ')'
        : 'Check removed for ' + job.equipment_name + '. This job needs follow-up.');
      close();
    } catch {
      if (input.current) setFailed(action);
      else toast.error('Could not confirm this change. Review the latest job details.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      aria-label={'Shop follow-up for ' + job.title}
      className="mb-2 min-w-0 space-y-2 rounded-md bg-muted/50 p-3 max-[360px]:px-1"
      onSubmit={event => { event.preventDefault(); void submit('save'); }}
    >
      <p className="text-xs">Private to the shop. This leaves the job unchanged and sends no customer notification.</p>
      <Label htmlFor={id} className="block leading-5">Next check ({timeZone})</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={id} ref={input} type="datetime-local" className="min-w-0 max-w-full max-[360px]:px-1.5 sm:w-64"
          value={value} disabled={saving || changed} aria-invalid={Boolean(value && !valid)}
          onChange={event => { setValue(event.target.value); setFailed(null); }}
        />
        <Button type="submit" size="sm" disabled={!valid || saving || changed}>
          {saving ? 'Saving…' : failed === 'save' ? 'Retry save' : 'Save check'}
        </Button>
        {job.next_check_at && (
          <Button type="button" variant="outline" size="sm" disabled={saving || changed} onClick={() => void submit('remove')}>
            {failed === 'remove' ? 'Retry removal' : 'Remove check'}
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={close}>Cancel</Button>
      </div>
      {changed && !saving ? <p role="alert">This job changed. Cancel and review the latest details before setting a check.</p>
        : failed && failed !== 'expired' ? <p role="alert">Could not confirm this change. Review the latest job details and retry.</p>
          : value && !valid && <p role="alert">Choose a future date and time in {timeZone}.</p>}
    </form>
  );
}

function FollowUpJobs({ rows, page, saveCheck }: { rows: FollowUpRow[]; page: number; saveCheck: SaveCheck }) {
  const { user } = useAuth();
  const { timeZone, formatDate, formatDateTime } = useFormatTimestamp();
  const id = useId();
  // Keep the original revision with the draft, even if a refresh replaces the row.
  const [editing, setEditing] = useState<FollowUpRow | null>(null);
  const active = rows.find(row => row.id === editing?.id);
  const trigger = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (!active && trigger.current) {
      trigger.current.focus();
      trigger.current = null;
    }
  }, [active]);

  return (
    <ol start={(page - 1) * FOLLOW_UP_PAGE_SIZE + 1} className="divide-y">
      {rows.map(job => {
        const label = id + job.id;
        const parts = partsLabel(job.parts_state);
        const technician = job.assignee_id === user?.id ? 'you' : job.assignee_name?.trim();
        const action = job.next_check_at ? 'Change next check' : 'Set next check';
        return (
          <li key={job.id} className="min-w-0 px-3">
            <div className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center sm:gap-3">
              <Link
                to={'/dashboard/work-orders/' + job.id}
                aria-labelledby={label} aria-describedby={label + '-details ' + label + '-state'}
                className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="min-w-0 flex-1 space-y-1 wrap-anywhere">
                  <p id={label} className="font-medium">{job.title}</p>
                  <p id={label + '-details'} className="text-xs text-muted-foreground">
                    {job.equipment_name} · {job.since_estimated ? 'Job created' : 'Since'} {formatDate(job.since_at)}
                    {job.progress_review && (
                      <> · <span className="whitespace-nowrap">In progress</span>{job.since_estimated && ' (start unknown)'}</>
                    )}
                    {job.assignee_id && (
                      <span className="block truncate" title={technician || undefined}>
                        {technician ? 'Assigned to ' + technician : 'Assigned'}
                      </span>
                    )}
                  </p>
                  <div id={label + '-state'} className="flex flex-wrap gap-1 text-xs font-medium">
                    {job.on_hold && <span className="rounded bg-muted px-2 py-1">On hold</span>}
                    {job.progress_review && <span className="rounded bg-muted px-2 py-1">Check progress</span>}
                    {parts && <span className="rounded bg-muted px-2 py-1">{parts}</span>}
                    {job.has_pm && <abbr title="Preventive maintenance" aria-label="preventive maintenance" className="rounded bg-primary/10 px-2 py-1 no-underline">PM</abbr>}
                    {!job.assignee_id && <span className="rounded bg-muted px-2 py-1">Unassigned</span>}
                  </div>
                </div>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
              <div className="flex min-w-0 items-center justify-between gap-2 sm:max-w-[55%]">
                <div className="min-w-0 wrap-anywhere text-xs sm:text-right">
                  <p className="font-medium">{!job.next_check_at ? 'No check set' : job.needs_check ? 'Check due' : 'Next check'}</p>
                  {job.next_check_at && <time dateTime={job.next_check_at} className="text-muted-foreground">
                    {formatDateTime(job.next_check_at)} ({timeZone})
                  </time>}
                </div>
                <Button type="button" variant="outline" size="sm" className="min-h-11 shrink-0"
                  aria-label={action + ' for ' + job.title + ' on ' + job.equipment_name}
                  aria-expanded={active?.id === job.id} disabled={Boolean(active)}
                  onClick={event => { trigger.current = event.currentTarget; setEditing(job); }}>
                  {action}
                </Button>
              </div>
            </div>
            {editing?.id === job.id && (
              <CheckEditor job={editing} changed={editing.follow_up_key !== job.follow_up_key}
                saveCheck={saveCheck} close={() => setEditing(null)} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function WorkFollowUpQueue({ onDashboard = false }: { onDashboard?: boolean }) {
  const navigation = useWorkQueuePage('followUp', FOLLOW_UP_PAGE_SIZE);
  const query = useWorkFollowUpQueue(navigation.page, onDashboard);
  const { data, saveCheck } = query;
  const { currentOrganization } = useOrganization();
  const action = isSingleUserShop(currentOrganization)
    ? 'Check your progress. Update the job or set a private check here.'
    : 'Ask the technician for an update or assign one. Set a private check here.';
  return (
    <WorkQueuePanel
      navigation={navigation}
      query={query}
      headline={data ? headline(data.total, data.due) : ''}
      description="Review holds, parts and jobs still in progress 24 hours after starting or resuming."
      instructions={action + ' Open a job and post Parts received to clear a parts wait. Resume a held job separately.'}
    >
      {data && <FollowUpJobs rows={data.rows} page={navigation.page} saveCheck={saveCheck} />}
    </WorkQueuePanel>
  );
}
