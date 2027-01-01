import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useEffect, useRef, useState } from 'react';
import FullCalendar, { type CalendarRef } from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import interactionPlugin from '@fullcalendar/react/interaction';
import timeGridPlugin from '@fullcalendar/react/timegrid';
import classicTheme from '@fullcalendar/react/themes/classic';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';
import '@fullcalendar/react/themes/classic/palette.css';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Plus } from 'lucide-react';
import { bindCalendarHover } from '@/features/work-orders/calendar/hover/bindCalendarHover';
import '@/features/work-orders/calendar/hover/calendarHover.css';
import { Button } from '@/components/ui/button';
import { calendarDayToIso, type CalendarDay } from '@/features/work-orders/calendar/dueDate';
import type { CalendarIntent } from '@/features/work-orders/calendar/intent';
import type { CalendarItem } from '@/features/work-orders/calendar/placement';
import { shiftCalendarAnchor, type CalendarRange } from '@/features/work-orders/calendar/url';
import { applyCalendarPointerIntent } from '@/features/work-orders/calendar/adapter/applyCalendarPointerIntent';
import { parseFullCalendarIntent } from '@/features/work-orders/calendar/adapter/parseFullCalendar';
import {
  localeFirstDay,
  rangeToFullCalendarView,
  toFullCalendarEvent,
} from '@/features/work-orders/calendar/adapter/toFullCalendar';

export type FullCalendarGridProps = {
  canCreate: boolean;
  items: readonly CalendarItem[];
  range: CalendarRange;
  anchor: CalendarDay;
  selectedWorkOrderId: string | null;
  onIntent: (intent: CalendarIntent) => void;
  onVisibleAnchorChange: (anchor: CalendarDay) => void;
  onMoreLinkDay: (day: CalendarDay) => void;
};

function civilDayFromDate(date: Date): CalendarDay {
  return { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate() };
}

function daysEqual(a: CalendarDay, b: CalendarDay): boolean {
  return a.y === b.y && a.m === b.m && a.d === b.d;
}

function jumpLabel(range: CalendarRange, direction: 'previous' | 'next'): string {
  switch (range) {
    case 'month':
      return direction === 'previous' ? 'Previous year' : 'Next year';
    case 'week':
      return direction === 'previous' ? 'Previous 4 weeks' : 'Next 4 weeks';
    case 'day':
      return direction === 'previous' ? 'Previous 7 days' : 'Next 7 days';
    default: {
      const _never: never = range;
      return _never;
    }
  }
}

export function FullCalendarGrid({
  canCreate,
  items,
  range,
  anchor,
  selectedWorkOrderId,
  onIntent,
  onVisibleAnchorChange,
  onMoreLinkDay,
}: FullCalendarGridProps) {
  const { formatTime } = useFormatTimestamp(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const calendarRef = useRef<CalendarRef>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const cueRef = useRef<HTMLDivElement>(null);
  const [viewTitle, setViewTitle] = useState('');
  const [todayDisabled, setTodayDisabled] = useState(false);
  const events = items.map((item) => {
    const { classNames, placementKind, ...event } = toFullCalendarEvent(item);
    return {
      ...event,
      className: [
        ...classNames,
        item.workOrderId === selectedWorkOrderId ? 'eq-cal-selected ring-2 ring-primary' : '',
      ].filter(Boolean).join(' '),
      extendedProps: {
        placementKind,
        workOrderId: item.workOrderId,
        dueAt: item.placement.kind === 'timed' ? item.placement.dueAt.epochMs : undefined,
      },
    };
  });

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    return bindCalendarHover(root, cueRef.current);
  }, [canCreate, items, range, anchor]);

  useEffect(() => {
    const api = calendarRef.current?.getApi();
    if (!api) return;
    const view = rangeToFullCalendarView(range);
    if (api.view.type !== view) {
      api.changeView(view, calendarDayToIso(anchor));
      return;
    }
    const current = civilDayFromDate(api.view.currentStart);
    if (!daysEqual(current, anchor)) {
      api.gotoDate(calendarDayToIso(anchor));
    }
  }, [anchor, range]);

  return (
    <div
      ref={rootRef}
      className="eq-work-order-calendar min-h-[36rem] [&_.fc]:h-full [&_.eq-cal-readonly]:cursor-not-allowed"
    >
      <div className="relative mb-2 flex min-h-9 items-center justify-center">
        <div className="absolute left-0 flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            aria-label={jumpLabel(range, 'previous')}
            onClick={() => onVisibleAnchorChange(shiftCalendarAnchor(range, anchor, -1))}
          >
            <ChevronsLeft className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            aria-label="Previous"
            onClick={() => calendarRef.current?.getApi().prev()}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
        </div>
        <h2 className="px-36 text-center text-lg font-semibold">{viewTitle}</h2>
        <div className="absolute right-0 flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8"
            disabled={todayDisabled}
            onClick={() => calendarRef.current?.getApi().today()}
          >
            Today
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            aria-label="Next"
            onClick={() => calendarRef.current?.getApi().next()}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8"
            aria-label={jumpLabel(range, 'next')}
            onClick={() => onVisibleAnchorChange(shiftCalendarAnchor(range, anchor, 1))}
          >
            <ChevronsRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <FullCalendar
        ref={calendarRef}
        plugins={[classicTheme, dayGridPlugin, timeGridPlugin, interactionPlugin]}
        className="fc"
        viewClass={({ view }) => `fc-${view.type}-view`}
        dayCellClass="fc-daygrid-day"
        dayCellInnerClass="fc-daygrid-day-frame"
        dayLaneClass="fc-timegrid-col"
        slotLaneClass="fc-timegrid-slot-lane"
        moreLinkClass="fc-more-link"
        eventTitleClass="eq-cal-event-title"
        eventMinHeight={22}
        slotEventOverlap={false}
        columnEventClass="me-1"
        eventContent={({ event, isMirror }) => {
          // The one-minute hit area isn't an appointment duration. For a
          // deadline show the due instant, not the estimated work start.
          if (isMirror || event.allDay || !event.start) return true;
          const { dueAt } = event.extendedProps;
          const at = typeof dueAt === 'number' ? new Date(dueAt) : event.start;
          return (
            <span className="eq-cal-event-body text-xs leading-5">
              <span className="eq-cal-event-title">{formatTime(at)} {event.title}</span>
            </span>
          );
        }}
        eventInteractive
        initialView={rangeToFullCalendarView(range)}
        initialDate={calendarDayToIso(anchor)}
        timeZone="local"
        snapDuration="00:15:00"
        eventDurationEditable={false}
        eventDragMinDistance={1}
        editable
        selectable={canCreate}
        selectMinDistance={4}
        selectMirror
        dayMaxEvents
        firstDay={localeFirstDay()}
        headerToolbar={false}
        events={events}
        eventClass={({ event, isMirror, isDragging }) => [
          'fc-event',
          event.allDay ? 'eq-cal-chip' : 'eq-cal-block',
          isMirror && 'fc-event-mirror',
          isDragging && 'fc-event-dragging',
        ].filter(Boolean).join(' ')}
        eventDragStart={() => rootRef.current?.classList.add('eq-cal-dragging')}
        eventDragStop={() => rootRef.current?.classList.remove('eq-cal-dragging')}
        moreLinkClick={(info) => {
          onMoreLinkDay(civilDayFromDate(info.date));
          return 'timeGridDay';
        }}
        dateClick={(info) => {
          if (!canCreate) return;
          applyCalendarPointerIntent(info.view.calendar, info, onIntent);
        }}
        select={(info) => {
          if (!canCreate) return;
          applyCalendarPointerIntent(info.view.calendar, info, onIntent);
        }}
        eventClick={(info) => {
          applyCalendarPointerIntent(info.view.calendar, info, onIntent);
        }}
        eventDrop={(info) => {
          const intent = parseFullCalendarIntent(info);
          if (!intent) {
            info.revert();
            return;
          }
          onIntent(intent);
        }}
        datesSet={(info) => {
          setViewTitle(info.view.title);
          const now = Date.now();
          setTodayDisabled(
            now >= info.view.currentStart.getTime() && now < info.view.currentEnd.getTime(),
          );
          const next = civilDayFromDate(info.view.currentStart);
          if (!daysEqual(next, anchor)) {
            onVisibleAnchorChange(next);
          }
        }}
      />
      {canCreate && <div
        ref={cueRef}
        className="eq-cal-create-cue"
        data-testid="calendar-create-cue"
        hidden
        aria-hidden
      >
        <Plus className="h-4 w-4 text-muted-foreground" />
      </div>}
    </div>
  );
}
