import { ChevronRight } from 'lucide-react';
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { OFFICE_PAGE_SIZE, type OfficeJob, useOfficeQueue } from '../hooks/useOfficeReview';
import { useWorkQueuePage } from '../hooks/useWorkQueuePage';
import { WorkQueuePanel } from './WorkQueuePanel';

function invoiceLabel(job: OfficeJob) {
  if (!job.needs_delivery) return job.delivery_confirmed ? 'Delivery confirmed' : 'Invoice resolved';
  if (job.paperwork_state && job.paperwork_state !== 'posted') return 'Finish paperwork';
  if (job.invoice_sync_failed || job.invoice_status === 'voided') return 'Check QuickBooks';
  if (job.invoice_status === 'draft') return 'Draft · Send invoice';
  return job.invoice_linked ? 'Check delivery' : 'Invoice needed';
}

export function WorkOfficeQueue({ onDashboard = false }: { onDashboard?: boolean }) {
  const navigation = useWorkQueuePage('billing', OFFICE_PAGE_SIZE);
  const query = useOfficeQueue(navigation.page, onDashboard);
  const { formatDate } = useFormatTimestamp();
  const id = useId();
  const { total, reviews, deliveries, rows } = query.data ?? { total: 0, reviews: 0, deliveries: 0, rows: [] };

  return (
    <WorkQueuePanel
      navigation={navigation}
      query={query}
      headline={total === 1 ? '1 completed job needs attention' : total + ' completed jobs need attention'}
      description={query.data ? reviews + ' to review · ' + deliveries + ' awaiting invoice delivery.' : 'Check completed jobs and invoices.'}
      instructions="Oldest first. A job can need both steps. Open a job for Office review. Use Back to return."
    >
      <ol start={(navigation.page - 1) * OFFICE_PAGE_SIZE + 1} className="divide-y">
        {rows.map(job => {
          const label = id + job.id;
          return (
            <li key={job.id}>
              <Link to={'/dashboard/work-orders/' + job.id + '?billing=review'}
                aria-labelledby={label} aria-describedby={label + '-details ' + label + '-tasks'}
                className="flex min-h-12 items-center gap-2 px-3 py-2 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <div className="min-w-0 flex-1 space-y-1 md:flex md:items-center md:gap-3 md:space-y-0">
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    <p id={label} className="font-medium">{job.title}</p>
                    <p id={label + '-details'} className="text-xs text-muted-foreground">
                      {job.equipment_name} · {job.completion_estimated ? 'Estimated completion' : 'Completed'} {formatDate(job.completed_at)}
                    </p>
                  </div>
                  <div id={label + '-tasks'} className="flex flex-wrap gap-1 text-xs font-medium md:max-w-[46%] md:justify-end">
                    {job.has_pm && <abbr title="Preventive maintenance" className="rounded bg-muted px-2 py-1 no-underline">PM</abbr>}
                    <span className="rounded bg-muted px-2 py-1">{job.needs_review ? 'Needs review' : 'Reviewed'}</span>
                    <span className="rounded bg-primary/10 px-2 py-1">{invoiceLabel(job)}</span>
                  </div>
                </div>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </ol>
    </WorkQueuePanel>
  );
}
