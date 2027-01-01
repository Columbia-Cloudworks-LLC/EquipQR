import { useCallback, useEffect, useId, useRef } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { getListPageCount } from '@/utils/listPagination';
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
  // Give Back a way to restore this queue without touching the team or work order filters.
  const [search, setSearch] = useSearchParams();
  const requested = Number(search.get('planning'));
  const expanded = Number.isSafeInteger(requested) && requested > 0 && requested <= Number.MAX_SAFE_INTEGER / PLANNING_PAGE_SIZE;
  const page = expanded ? requested : 1;
  const { data, managedTeamsOnly, isPending, isError, refetch } = useWorkPlanningQueue(page, onDashboard);
  const id = useId();
  const listHeading = useRef<HTMLParagraphElement>(null);
  const focusPage = useRef(false);
  const total = data?.total ?? 0;
  const pages = getListPageCount(total, PLANNING_PAGE_SIZE);
  const outOfRange = total > 0 && page > pages;

  const showPage = useCallback((target: number | null) => {
    const next = new URLSearchParams(search);
    if (target === null) next.delete('planning');
    else next.set('planning', String(target));
    setSearch(next, { replace: true, preventScrollReset: true });
  }, [search, setSearch]);

  useEffect(() => {
    if (isError || isPending || !expanded) return;
    if (outOfRange) {
      showPage(1);
    } else if (focusPage.current && listHeading.current) {
      focusPage.current = false;
      listHeading.current.focus();
    }
  }, [expanded, isError, isPending, outOfRange, page, showPage]);

  const loading = isPending || outOfRange;
  if (!isError && !total && !(expanded && loading)) return null;
  const scope = managedTeamsOnly ? 'Teams you manage.' : 'All teams, including equipment without a team.';

  return (
    <section aria-label="Work needing planning" className="overflow-hidden rounded-lg border bg-card text-sm">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-2 sm:gap-x-3">
        <div className="flex items-center gap-2 sm:self-end">
          <CalendarClock aria-hidden className="hidden size-5 shrink-0 text-primary sm:block" />
          <p id={id + '-count'} role="status" className="font-semibold">
            {isError ? 'Could not load jobs needing planning.'
              : loading ? 'Loading jobs needing planning…'
                : total === 1 ? '1 job needs planning' : total + ' jobs need planning'}
          </p>
        </div>
        <Button
          type="button" variant="outline" size="sm" className="min-h-11 sm:row-span-2"
          aria-describedby={id + '-count ' + id + '-scope'}
          aria-expanded={isError ? undefined : expanded}
          aria-controls={expanded && !isError ? id : undefined}
          onClick={() => {
            if (isError) void refetch();
            else showPage(expanded ? null : 1);
          }}
        >
          {isError ? 'Retry planning' : expanded ? 'Close planning' : 'Review planning'}
        </Button>
        <p id={id + '-scope'} className="col-span-2 text-xs text-muted-foreground sm:col-span-1 sm:self-start sm:pl-7">
          {scope} Check assignments and past visits. For work at the shop, share an In-shop work update.
        </p>
      </div>
      {expanded && !isError && (
        <div id={id} aria-busy={loading} className="border-t">
          {!loading && data && (
            <>
              <p ref={listHeading} tabIndex={-1} className="bg-muted/50 px-3 py-2 text-xs">
                Oldest first. Open a job and use browser Back to return. Your filters stay in place.
              </p>
              <PlanningJobs rows={data.rows} page={page} />
              {pages > 1 && (
                <nav aria-label="Planning pages" className="flex items-center justify-center gap-3 border-t px-3 py-1">
                  <Button
                    type="button" variant="ghost" size="icon" className="size-11"
                    aria-label="Previous planning page" disabled={page <= 1}
                    onClick={() => { focusPage.current = true; showPage(page - 1); }}
                  >
                    <ChevronLeft aria-hidden />
                  </Button>
                  <span role="status" className="text-xs">Page {page} of {pages}</span>
                  <Button
                    type="button" variant="ghost" size="icon" className="size-11"
                    aria-label="Next planning page" disabled={page >= pages}
                    onClick={() => { focusPage.current = true; showPage(page + 1); }}
                  >
                    <ChevronRight aria-hidden />
                  </Button>
                </nav>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
