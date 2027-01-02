import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { cn } from '@/lib/utils';
import { formatDueDisplay, parseDue } from '../calendar';
import type { WorkOrder } from '../types/workOrder';
import { isPmRequest } from '../utils/pmRequest';
import { resolveWorkOrderAssignment } from '../utils/resolveWorkOrderAssignment';
import { formatStatus, getWorkOrderStatusColor, isOverdue } from '../utils/workOrderHelpers';
import WorkOrderCard, { type WorkOrderCardProps } from './WorkOrderCard';

type QueueProps = Pick<WorkOrderCardProps, 'onNavigate' | 'canDelete' | 'onDeleteClick'> & {
  workOrders: WorkOrder[];
};

function OrderRow({ order, selected, onSelect }: {
  order: WorkOrder;
  selected: boolean;
  onSelect: () => void;
}) {
  const { formatDate, formatDateTime } = useFormatTimestamp();
  const due = formatDueDisplay(parseDue(order), { formatDay: formatDate, formatTimed: formatDateTime });
  const late = isOverdue(order.due_date, order.status, order.due_date_has_time);
  const assignment = resolveWorkOrderAssignment(order);
  const pending = '_isPendingSync' in order && Boolean(order._isPendingSync);

  return (
    <div className={cn(
      'relative flex items-stretch border-l-[3px] transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-ring',
      selected ? 'border-l-primary bg-primary/10' : 'border-l-transparent hover:bg-muted/60',
    )}>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(7rem,42%)] gap-x-3 gap-y-1 px-3 py-3 text-left text-sm"
      >
        <span className="truncate font-semibold" title={order.title}>
          {order.status === 'submitted' && order.has_pm && !isPmRequest(order.title) && 'PM · '}
          {order.title}
        </span>
        <span className={cn('justify-self-end rounded-full border px-2 py-0.5 text-xs font-semibold', getWorkOrderStatusColor(order.status))}>
          {formatStatus(order.status)}
        </span>
        <span className="truncate text-xs text-muted-foreground" title={order.equipmentName ?? undefined}>
          {order.equipmentName || 'No equipment'}
        </span>
        <span className="flex min-w-0 flex-col gap-y-1 text-right text-xs text-muted-foreground">
          <span className="truncate">{assignment.id ? assignment.name || 'Assigned' : 'Unassigned'}</span>
          {due && <span className={cn(late && 'font-medium text-destructive')}>{late ? 'Overdue' : 'Due'} {due}</span>}
        </span>
        {(pending || order.priority === 'high') && (
          <span className="col-span-full text-xs font-medium text-warning">
            {[pending && 'Pending sync', order.priority === 'high' && 'High priority'].filter(Boolean).join(' · ')}
          </span>
        )}
      </button>
      <Link
        className="grid min-w-10 place-items-center text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:min-w-11"
        aria-label={'Open ' + order.title}
        to={'/dashboard/work-orders/' + order.id}
      >
        <ArrowUpRight className="size-4" aria-hidden />
      </Link>
    </div>
  );
}

export function WorkOrderQueue({ workOrders, ...actions }: QueueProps) {
  const [selectedId, setSelectedId] = useState<string>();
  // Only inspect a result from this page, even when a filter or team changes.
  const selected = workOrders.find(order => order.id === selectedId) ?? workOrders[0];
  if (!selected) return null;

  return (
    <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(19rem,1fr)] items-start gap-4">
      <section aria-label="Work queue" className="min-w-0 divide-y rounded-lg border bg-card">
        <div className="flex justify-between gap-2 bg-muted/40 px-4 py-2 font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          <span>Order / Equipment</span>
          <span>Status / Assignee</span>
        </div>
        {workOrders.map(order => (
          <OrderRow key={order.id} order={order} selected={selected.id === order.id} onSelect={() => setSelectedId(order.id)} />
        ))}
      </section>
      <aside
        aria-label="Selected work order"
        data-sticky-workspace=""
        className="sticky top-4 max-h-[calc(100dvh-2rem)] min-w-0 space-y-2 overflow-y-auto"
      >
        <WorkOrderCard key={selected.id} workOrder={selected} isAboveTheFold {...actions} />
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="flex-1">
            <Link to={'/dashboard/work-orders/' + selected.id}>Open work order <ArrowUpRight aria-hidden /></Link>
          </Button>
          {selected.equipment_id && (
            <Button asChild variant="ghost">
              <Link to={'/dashboard/equipment/' + selected.equipment_id}>Equipment record</Link>
            </Button>
          )}
        </div>
      </aside>
    </div>
  );
}
