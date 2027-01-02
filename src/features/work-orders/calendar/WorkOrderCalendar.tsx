import { FullCalendarGrid } from '@/features/work-orders/calendar/adapter/FullCalendarGrid';
import type { WorkOrderCalendarProps } from '@/features/work-orders/calendar/intent';

export function WorkOrderCalendar({
  canCreate,
  items,
  range,
  anchor,
  selectedWorkOrderId,
  onIntent,
  onChromeChange,
}: WorkOrderCalendarProps) {
  return (
    <div className="space-y-2" data-testid="work-order-calendar">
      <p className="text-xs text-muted-foreground">Local times. Visits and deadlines appear separately. Dragging changes only a deadline. Jobs without a visible plan or deadline appear on the date created.</p>
      <FullCalendarGrid
        canCreate={canCreate}
        items={items}
        range={range}
        anchor={anchor}
        selectedWorkOrderId={selectedWorkOrderId}
        onIntent={onIntent}
        onVisibleAnchorChange={(nextAnchor) => onChromeChange({
          surface: 'calendar',
          range,
          anchor: nextAnchor,
          selectedWorkOrderId,
        })}
        onMoreLinkDay={(day) => onChromeChange({
          surface: 'calendar',
          range: 'day',
          anchor: day,
          selectedWorkOrderId,
        })}
      />
    </div>
  );
}
