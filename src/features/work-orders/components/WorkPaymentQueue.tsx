import { ChevronRight } from 'lucide-react';
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { PAYMENT_PAGE_SIZE, usePaymentQueue } from '../hooks/usePaymentFollowUp';
import { useWorkQueuePage } from '../hooks/useWorkQueuePage';
import { WorkQueuePanel } from './WorkQueuePanel';

function headline(total: number, due: number) {
  if (!due) return total === 1 ? '1 invoice · Check scheduled' : total + ' invoices · All checks scheduled';
  if (total === 1) return '1 invoice needs a check now';
  return due + ' of ' + total + ' invoices ' + (due === 1 ? 'needs' : 'need') + ' a check now';
}

export function WorkPaymentQueue({ onDashboard = false }: { onDashboard?: boolean }) {
  const navigation = useWorkQueuePage('payments', PAYMENT_PAGE_SIZE);
  const query = usePaymentQueue(navigation.page, onDashboard);
  const { formatDate, formatDateTime, timeZone } = useFormatTimestamp();
  const id = useId();
  const { data } = query;

  return (
    <WorkQueuePanel
      navigation={navigation}
      query={query}
      headline={data ? headline(data.total, data.due) : ''}
      description={data ? data.overdue + ' overdue · ' + data.verify + ' to verify first.' : 'Check sent invoices.'}
      instructions="Earliest checks first. Open a job to review payment or set a private check. Verify payment before contacting anyone."
    >
      <ol start={(navigation.page - 1) * PAYMENT_PAGE_SIZE + 1} className="divide-y" data-clarity-mask="true">
        {data?.rows.map(job => {
          const label = id + job.follow_up_id;
          const next = job.next_check_at ?? (!job.needs_check ? job.sort_at : null);
          return (
            <li key={job.follow_up_id}>
              <Link to={'/dashboard/work-orders/' + job.id + '?payments=review&delivery=' + encodeURIComponent(job.follow_up_id)}
                aria-labelledby={label} aria-describedby={label + '-details ' + label + '-tasks'}
                className="flex min-h-12 items-center gap-2 px-3 py-2 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <div className="min-w-0 flex-1 space-y-1 wrap-anywhere md:flex md:items-center md:gap-3 md:space-y-0">
                  <div className="min-w-0 flex-1">
                    <p id={label} className="font-medium">
                      {job.title}{job.delivery_count > 1 && ' · Invoice ' + job.delivery_number + ' of ' + job.delivery_count}
                    </p>
                    <div id={label + '-details'} className="text-xs text-muted-foreground">
                      <p>{job.equipment_name}{job.has_pm && ' · PM'}</p>
                      <p>{job.invoice_due_date ? 'Invoice due ' + formatDate(job.invoice_due_date) + ' (UTC)' : 'No invoice due date'}
                        {job.manual_delivery && ' · Sent manually'}</p>
                    </div>
                  </div>
                  <div id={label + '-tasks'} className="space-y-1 text-xs md:max-w-[48%] md:text-right">
                    <div className="flex flex-wrap gap-1 font-medium md:justify-end">
                      <span className="rounded bg-primary/10 px-2 py-1">{job.needs_check ? 'Check now' : 'Check scheduled'}</span>
                      {job.overdue && <span className="rounded bg-muted px-2 py-1">Overdue</span>}
                      {job.due_today && <span className="rounded bg-muted px-2 py-1">Due today</span>}
                      {job.invoice_status === 'partially_paid' && <span className="rounded bg-muted px-2 py-1">Partially paid</span>}
                      {job.verify_first && <span className="rounded bg-muted px-2 py-1">Verify first</span>}
                    </div>
                    {next && <p className="text-muted-foreground">{job.needs_check ? 'Check due ' : 'Next check '}
                      <time dateTime={next}>{formatDateTime(next)} ({timeZone})</time></p>}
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
