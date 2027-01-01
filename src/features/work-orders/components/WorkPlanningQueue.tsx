import { useId } from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useWorkQueuePage } from '../hooks/useWorkQueuePage';
import { WorkQueuePanel } from './WorkQueuePanel';
import { PLANNING_PAGE_SIZE, type PlanningRow, useWorkPlanningQueue } from '../hooks/useWorkPlanningQueue';

function PlanningJobs({ rows, page }: { rows: PlanningRow[]; page: number }) {
  const { formatDate, formatDateTime } = useFormatTimestamp();
  const id = useId();
  return (
    <ol start={(page - 1) * PLANNING_PAGE_SIZE + 1} className="divide-y">
      {rows.map(job => {
        const label = id + job.id;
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
                    {job.equipment_name} · Created {formatDate(job.created_date)}
                    {job.scheduled_for && <> · Visit {formatDateTime(job.scheduled_for)}</>}
                  </p>
                </div>
                <div id={label + '-reasons'} className="flex flex-wrap gap-1 text-xs font-medium">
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
  const total = query.data?.total ?? 0;

  return (
    <WorkQueuePanel
      navigation={navigation}
      query={query}
      headline={total === 1 ? '1 job needs planning' : total + ' jobs need planning'}
      description="Check assignments and past visits. For work at the shop, share an In-shop work update."
      instructions="Oldest first. Open a job and use browser Back to return. Your filters stay in place."
    >
      {query.data && <PlanningJobs rows={query.data.rows} page={navigation.page} />}
    </WorkQueuePanel>
  );
}
