import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, ClipboardList, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useEquipmentOpenWorkOrders } from '@/features/equipment/hooks/useEquipmentOpenWorkOrders';
import { formatStatus, getPriorityTextColor } from '@/features/work-orders/utils/workOrderHelpers';
import { persistDashboardOrganizationSelection } from '@/utils/organizationSelection';
import { cn } from '@/lib/utils';

interface Props {
  organizationId: string;
  equipmentId: string;
  currentOrderId?: string;
}

const severity: Record<number, string> = { 3: 'Repair', 4: 'Immediate', 5: 'Unsafe' };

export default function EquipmentQROpenWorkOrders({ organizationId, equipmentId, currentOrderId }: Props) {
  const { data, isLoading, isError, refetch } = useEquipmentOpenWorkOrders(organizationId, equipmentId, currentOrderId);
  const { formatDate } = useFormatTimestamp();
  const [expanded, setExpanded] = useState(false);
  const goToShop = () => persistDashboardOrganizationSelection(organizationId);

  if (isLoading) return <div className="h-11 animate-pulse rounded-lg border bg-muted/40" aria-hidden="true" />;
  if (isError) return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      Could not check other open work.
      <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
    </div>
  );
  if (!data) return null;

  const { items, faults } = data;
  const total = items.length;
  if (currentOrderId && !total && !faults.length) return null;
  const heading = total
    ? `${total} ${currentOrderId ? 'other ' : ''}open work order${total === 1 ? '' : 's'} on this machine`
    : faults.length ? 'Check-in issues on this machine' : 'No open work orders on this machine';
  return (
    <section aria-label={heading} data-testid="qr-open-work-orders"
      className={cn('min-w-0 rounded-lg border', total || faults.length ? 'border-warning/40 bg-warning/5' : 'bg-muted/30')}>
      <h2 className="flex items-center gap-2 px-3 py-2.5 text-sm font-semibold">
        <ClipboardList className="h-4 w-4 shrink-0" aria-hidden />{heading}
      </h2>
      {faults.length > 0 && (
        <Link to={`/dashboard/equipment/${equipmentId}?tab=check-ins`} onClick={goToShop} reloadDocument={!currentOrderId}
          className="block border-t px-3 py-2 text-sm hover:bg-accent/40">
          <span className="flex items-center gap-2 font-medium"><TriangleAlert className="h-4 w-4 text-warning" />
            Failed check-in items · View checks
          </span>
          {faults.map((fault, index) => (
            <span key={index} className="block break-words">{fault.title} · {formatDate(fault.submitted_at)}</span>
          ))}
        </Link>
      )}
      {total > 0 && <ul className="divide-y divide-border/50 border-t">
        {(expanded ? items : items.slice(0, 3)).map((order, position) => (
          <li key={order.id}>
            <Link to={`/dashboard/work-orders/${order.id}`} reloadDocument={!currentOrderId} onClick={goToShop}
              className="flex min-h-[44px] items-center gap-2 px-3 py-2 text-sm hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <span className="min-w-0 flex-1">
                <span className="block break-words font-medium">{order.title}</span>
                <span className="block text-xs text-muted-foreground">
                  {formatStatus(order.status)} · <span className={getPriorityTextColor(order.priority)}>
                    {order.priority[0].toUpperCase() + order.priority.slice(1)} priority
                  </span>{order.has_pm && ' · PM'}
                </span>
                {order.flags.map((flag, index) => (
                  <span key={index} className="block break-words text-xs font-medium text-destructive">
                    {severity[flag.condition]} · {flag.title}
                  </span>
                ))}
              </span>
              {!currentOrderId && position === 0 ? (
                <span className="flex min-h-11 shrink-0 items-center gap-1 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground">
                  Open <ChevronRight className="size-4" aria-hidden />
                </span>
              ) : (
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              )}
            </Link>
          </li>
        ))}
      </ul>}
      {total > 3 && <Button size="sm" variant="ghost" className="w-full border-t" aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}>{expanded ? 'Show fewer' : `Show all ${total} work orders`}</Button>}
    </section>
  );
}
