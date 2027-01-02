import { useId } from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useWorkQueuePage } from '../hooks/useWorkQueuePage';
import { WorkQueuePanel } from './WorkQueuePanel';
import { PLANNING_PAGE_SIZE, type PlanningRow, useWorkPlanningQueue } from '../hooks/useWorkPlanningQueue';

function PlanningJobs({ rows, page }: { rows: PlanningRow[]; page: number }) {
  const { formatDate, formatDateTime, timeZone } = useFormatTimestamp();
  const { user } = useAuth();
  const id = useId();
  return (
    <ol start={(page - 1) * PLANNING_PAGE_SIZE + 1} className="divide-y">
      {rows.map(job => {
        const label = id + job.id;
        const technician = job.assignee_id === user?.id ? 'you' : job.assignee_name?.trim();
        return (
          <li key={job.id}>
            <Link
              to={'/dashboard/work-orders/' + job.id}
              aria-labelledby={label}
              aria-describedby={label + '-details ' + label + '-reasons'}
              className="flex min-h-12 items-center gap-2 px-3 py-2 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <div className="min-w-0 flex-1 space-y-1 md:flex md:items-center md:gap-3 md:space-y-0">
                <div className="min-w-0 flex-1 wrap-anywhere">
                  <p id={label} className="font-medium">{job.title}</p>
                  <p id={label + '-details'} className="text-xs text-muted-foreground">
                    {job.equipment_name}
                    {job.assignee_id && <> · {technician ? 'Assigned to ' + technician : 'Assigned'}</>}
                    {job.scheduled_for ? (
                      <span className="block">Visit {formatDateTime(job.scheduled_for)} ({timeZone})</span>
                    ) : job.in_shop_since ? (
                      <span className="block">In shop since {formatDateTime(job.in_shop_since)} ({timeZone})</span>
                    ) : <> · Created {formatDate(job.created_date)}</>}
                  </p>
                </div>
                <div id={label + '-reasons'} className="flex flex-wrap gap-1 text-xs font-medium md:max-w-[45%] md:justify-end">
                  {job.start_check_at && (
                    <span className="rounded bg-primary/15 px-2 py-1 font-semibold">No start recorded</span>
                  )}
                  {job.has_pm && <abbr title="Preventive maintenance" aria-label="preventive maintenance" className="rounded bg-primary/10 px-2 py-1 no-underline">PM</abbr>}
                  {!job.assignee_id && <span className="rounded bg-muted px-2 py-1">Needs assignee</span>}
                  {job.in_shop ? <span className="rounded bg-muted px-2 py-1">In-shop work</span> : !job.scheduled_for
                    ? <span className="rounded bg-muted px-2 py-1">Needs visit</span>
                    : job.visit_passed && <span className="rounded bg-muted px-2 py-1">Visit time passed</span>}
                </div>
              </div>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

export function WorkPlanningQueue({ onDashboard = false }: { onDashboard?: boolean }) {
  const navigation = useWorkQueuePage('planning', PLANNING_PAGE_SIZE);
  const query = useWorkPlanningQueue(navigation.page, onDashboard);
  const { total = 0, starts } = query.data ?? {};
  const planning = total === 1 ? '1 job needs planning' : total + ' jobs need planning';
  const checks = starts ? starts + (starts === 1 ? ' start' : ' starts') + ' to confirm' : '';
  const lastStartPage = Math.ceil((starts ?? 0) / PLANNING_PAGE_SIZE);
  const where = lastStartPage > 1
    ? 'Check pages 1–' + lastStartPage + ' for missing starts.'
    : navigation.page > 1 ? 'Check page 1 for missing starts.' : 'Starts to confirm come first.';

  return (
    <WorkQueuePanel
      navigation={navigation}
      query={query}
      headline={checks ? checks + ' · ' + planning : planning}
      description={checks
        ? 'Check for a missing start at the visit time or after 24 hours in the shop.'
        : 'Check assignments and past visits. For work at the shop, share an In-shop work update.'}
      instructions={checks
        ? where + ' Check your own job or call the technician. Update the status or share a new visit time.'
        : 'Oldest first. Open a job and use browser Back to return. Your filters stay in place.'}
    >
      {query.data && <PlanningJobs rows={query.data.rows} page={navigation.page} />}
    </WorkQueuePanel>
  );
}
