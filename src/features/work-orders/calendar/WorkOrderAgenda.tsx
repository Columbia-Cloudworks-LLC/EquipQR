import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { calendarDayInTimeZone, calendarDayToIso, compareDay, parseCalendarDay, todayLocal, type CalendarDay } from './dueDate';
import type { CalendarItem } from './placement';
import type { CalendarRange } from './url';
import { localeFirstDay } from './adapter/toFullCalendar';
import { formatStatus, getWorkOrderStatusColor } from '@/features/work-orders/utils/workOrderHelpers';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';

interface WorkOrderAgendaProps {
  items: readonly CalendarItem[];
  range: CalendarRange;
  anchor: CalendarDay;
  onDateChange: (day: CalendarDay) => void;
  onRangeChange: (range: CalendarRange) => void;
  onSelect: (id: string) => void;
}

export function WorkOrderAgenda({ items, range, anchor, onDateChange, onRangeChange, onSelect }: WorkOrderAgendaProps) {
  const { formatTime, timeZone } = useFormatTimestamp(Intl.DateTimeFormat().resolvedOptions().timeZone);
  // A shared month link opens the week containing its anchor; its URL stays intact.
  const grain = range === 'day' ? 'day' : 'week';
  const anchorDate = new Date(anchor.y, anchor.m - 1, anchor.d);
  const start = new Date(anchorDate);
  if (grain === 'week') start.setDate(start.getDate() - (start.getDay() - localeFirstDay() + 7) % 7);
  const days = Array.from({ length: grain === 'day' ? 1 : 7 }, (_, i) => {
    const date = new Date(start);
    date.setDate(date.getDate() + i);
    return date;
  });
  const move = (direction: number) => {
    const next = new Date(anchorDate);
    next.setDate(next.getDate() + direction * days.length);
    onDateChange(todayLocal(next.getTime()));
  };
  const dayLabel = (date: Date) => date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
  const grouped = new Map<string, CalendarItem[]>();
  for (const item of items) {
    const p = item.placement;
    const day = p.kind === 'plan'
      ? calendarDayInTimeZone(Date.parse(p.plan.at), timeZone)
      : p.kind === 'timed'
        ? calendarDayInTimeZone(p.dueAt.epochMs, timeZone)
        : p.kind === 'dueDay'
          ? p.day
          : p.createdEpochMs != null
            ? calendarDayInTimeZone(p.createdEpochMs, timeZone)
            : p.createdOn;
    const key = calendarDayToIso(day);
    grouped.set(key, [...(grouped.get(key) ?? []), item]);
  }

  const isItemOverdue = (item: CalendarItem) => {
    if (item.status === 'completed' || item.status === 'cancelled') return false;
    if (item.placement.kind === 'dueDay') {
      return compareDay(item.placement.day, calendarDayInTimeZone(Date.now(), timeZone)) < 0;
    }
    return item.overdue;
  };

  return (
    <section className="space-y-4" aria-label="Work order agenda" data-testid="work-order-agenda">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Agenda range">
          {(['day', 'week'] as const).map(value => (
            <Button key={value} variant={grain === value ? 'secondary' : 'outline'} className="h-11" aria-pressed={grain === value} onClick={() => onRangeChange(value)}>
              {value === 'day' ? 'Day' : 'Week'}
            </Button>
          ))}
          <Button variant="outline" className="h-11" onClick={() => onDateChange(calendarDayInTimeZone(Date.now(), timeZone))}>Today</Button>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={`Previous ${grain}`} onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" /></Button>
          <Input type="date" aria-label="Agenda date" className="h-11 min-w-0 flex-1" value={calendarDayToIso(anchor)} onChange={event => {
            const day = parseCalendarDay(event.target.value);
            if (day) onDateChange(day);
          }} />
          <Button variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={`Next ${grain}`} onClick={() => move(1)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <h2 className="text-base font-semibold" aria-live="polite">{grain === 'day' ? dayLabel(anchorDate) : `Week of ${dayLabel(start)}`}</h2>
        <p className="text-xs text-muted-foreground">Local times. Visits and deadlines appear separately. Jobs without a visible plan or deadline appear on the date created.</p>
      </div>
      {days.map(date => {
        const key = calendarDayToIso(todayLocal(date.getTime()));
        const rows = [...(grouped.get(key) ?? [])].sort((a, b) => {
          const time = (item: CalendarItem) => item.placement.kind === 'plan'
            ? Date.parse(item.placement.plan.at)
            : item.placement.kind === 'timed' ? item.placement.dueAt.epochMs : 0;
          return time(a) - time(b) || a.title.localeCompare(b.title);
        });
        return (
          <section key={key} aria-label={dayLabel(date)} className="space-y-2">
            <h3 className="border-b pb-2 text-sm font-semibold">{dayLabel(date)}</h3>
            {rows.length === 0 ? <p className="py-2 text-sm text-muted-foreground">No work orders for this date.</p> : (
              <ul className="space-y-2">
                {rows.map(item => (
                  <li key={item.placement.kind + item.workOrderId}>
                    <button type="button" onClick={() => onSelect(item.workOrderId)} className="w-full rounded-lg border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="block wrap-anywhere font-medium">{item.title}</span>
                      <span className="my-1 block text-sm">
                        {item.placement.kind === 'plan' ? (
                          <>
                            {item.placement.plan.kind === 'scheduled'
                              ? 'Visit ' + formatTime(item.placement.plan.at)
                              : 'In-shop plan posted · No visit needed'}
                            {item.placement.noStart && <span className="block font-semibold text-destructive">No start recorded</span>}
                          </>
                        ) : item.placement.kind === 'timed' ? `Due ${formatTime(new Date(item.placement.dueAt.epochMs))}`
                          : item.placement.kind === 'unscheduled' ? 'No deadline' : 'All-day due date'}
                        {isItemOverdue(item) && <span className="ml-2 font-medium text-destructive">Overdue</span>}
                      </span>
                      <Badge className={getWorkOrderStatusColor(item.status)}>{formatStatus(item.status)}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </section>
  );
}
