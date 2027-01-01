import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkOrderFixture } from '../utils/createWorkOrderFixture';
import { usePlanClock } from '../hooks/usePlanClock';
import { parseFullCalendarIntent } from './adapter/parseFullCalendar';
import { toFullCalendarEvent } from './adapter/toFullCalendar';
import { toCalendarItems } from './placement';
import { AssignedVisits } from './AssignedVisits';
import { WorkOrderAgenda } from './WorkOrderAgenda';
import { WorkOrderCalendarPanel } from './WorkOrderCalendarPanel';

vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({
    timeZone: 'UTC',
    formatTime: (value: Date | string) => new Date(value).toISOString().slice(11, 16),
    formatDateTime: (value: Date | string) => new Date(value).toISOString(),
    formatDate: (value: Date) => value.toISOString().slice(0, 10),
  }),
}));

const plan = { kind: 'scheduled' as const, at: '2027-01-02T00:15:00.000Z' };
const when = Date.parse(plan.at);
const editable = { kind: 'editable' as const };
const order = createWorkOrderFixture({
  status: 'assigned', assignee_id: 'tech', visitPlan: plan, title: 'Inspect pump', estimated_hours: 4,
});
afterEach(() => { vi.useRealTimers(); });

describe('calendar appointments', () => {
  it('places a visit with no deadline at its confirmed time and never lets a drag change the deadline', () => {
    const items = toCalendarItems(order, editable, 'UTC', when - 1);
    expect(items).toHaveLength(1);
    const event = toFullCalendarEvent(items[0]);
    expect(event).toMatchObject({ start: plan.at, editable: false, title: 'Visit · Inspect pump' });
    const payload = { ...event, extendedProps: { placementKind: event.placementKind, workOrderId: order.id } };
    expect(parseFullCalendarIntent({ event: payload })).toEqual({ type: 'select', workOrderId: order.id });
    expect(parseFullCalendarIntent({ event: payload, oldEvent: payload })).toBeNull();
  });

  it('keeps a coincident visit and deadline separate on the grid and phone, both opening the same job', () => {
    const items = toCalendarItems({ ...order, due_date: plan.at, due_date_has_time: true }, editable, 'UTC', when);
    const [visit, deadline] = items.map(toFullCalendarEvent);
    expect(visit.id).not.toBe(deadline.id);
    expect(visit.start).toBe(plan.at);
    expect(visit.title).toContain('No start recorded');
    expect(deadline).toMatchObject({ id: order.id, end: plan.at, editable: true, title: 'Due · Inspect pump' });
    const select = vi.fn();
    render(<WorkOrderAgenda items={items} range="day" anchor={{ y: 2027, m: 1, d: 2 }}
      onSelect={select} onDateChange={vi.fn()} onRangeChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Inspect pump.*Visit 00:15.*No start recorded/ }));
    fireEvent.click(screen.getByRole('button', { name: /Inspect pump.*Due 00:15/ }));
    expect(select.mock.calls).toEqual([[order.id], [order.id]]);
    expect(screen.queryByText(/Unscheduled|Overdue/)).toBeNull();
  });

  it('uses the visit day and a later deadline day, with both markers linking to the original job', () => {
    const items = toCalendarItems({ ...order, due_date: '2027-01-05' }, editable, 'UTC', when - 1);
    const [visit, deadline] = items.map(toFullCalendarEvent);
    expect(visit).toMatchObject({ start: plan.at, editable: false });
    expect(deadline).toMatchObject({ start: '2027-01-05', editable: true });
    const select = vi.fn();
    const day = (d: number) => <WorkOrderAgenda items={items} range="day" anchor={{ y: 2027, m: 1, d }}
      onSelect={select} onDateChange={vi.fn()} onRangeChange={vi.fn()} />;
    const { rerender } = render(day(2));
    fireEvent.click(screen.getByRole('button', { name: /Inspect pump.*Visit 00:15/ }));
    expect(screen.queryByText('All-day due date')).toBeNull();
    rerender(day(5));
    fireEvent.click(screen.getByRole('button', { name: /Inspect pump.*All-day due date/ }));
    expect(screen.queryByText(/Visit 00:15/)).toBeNull();
    expect(select.mock.calls).toEqual([[order.id], [order.id]]);
  });

  it('keeps the panel read-only with an actual visit and a working job link', () => {
    render(<MemoryRouter>
      <WorkOrderCalendarPanel workOrder={order} now={when} editability={{ kind: 'readOnly', reason: 'forbidden' }}
        onClose={vi.fn()} onDueWrite={vi.fn()} />
    </MemoryRouter>);
    expect(screen.getByText('Current visit')).toBeVisible();
    expect(screen.getByText(plan.at)).toBeVisible();
    expect(screen.getByText('No deadline')).toBeVisible();
    expect(screen.getByText('No start recorded')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open details' })).toHaveAttribute('href', '/dashboard/work-orders/' + order.id);
    expect(screen.queryByRole('button', { name: 'Add time' })).toBeNull();
  });

  it('keeps in-shop plans distinct from appointments and waits for 24 elapsed hours', () => {
    const bench = { ...order, visitPlan: { ...plan, kind: 'in_shop' as const } };
    const at = when + 86_400_000;
    const earlier = toCalendarItems(bench, editable, 'UTC', at - 1);
    const due = toCalendarItems(bench, editable, 'UTC', at);
    expect(toFullCalendarEvent(earlier[0])).toMatchObject({ title: 'In-shop plan posted · Inspect pump', allDay: true });
    expect(toFullCalendarEvent(due[0]).title).toContain('No start recorded');
  });

  it.each(['in_progress', 'on_hold', 'completed', 'cancelled'] as const)('never infers a missing start for %s work', status => {
    const [item] = toCalendarItems({ ...order, status }, editable, 'UTC', when + 1);
    expect(toFullCalendarEvent(item).title).not.toContain('No start recorded');
  });

  it('keeps closed and imported work off the assigned review and updates active visits exactly at the start', () => {
    vi.useFakeTimers();
    vi.setSystemTime(when - 5_000);
    const rows = [
      order,
      { ...order, id: 'other', title: 'Other technician', assignee_id: 'another-user' },
      { ...order, id: 'closed', title: 'Closed', status: 'completed' as const },
      { ...order, id: 'import', title: 'Imported', is_historical: true },
      { ...order, id: 'unplanned', title: 'Deadline alone', visitPlan: undefined, due_date: plan.at },
    ];
    function Calendar() {
      const now = usePlanClock(rows);
      return <AssignedVisits orders={rows} userId="tech" now={now} />;
    }
    render(<MemoryRouter><Calendar /></MemoryRouter>);
    fireEvent.click(screen.getByText('Assigned to you · All your teams'));
    expect(screen.getByText(/Next visit/)).toBeVisible();
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Inspect pump/ })).toHaveAttribute('href', '/dashboard/work-orders/' + order.id);
    expect(screen.queryByText(/No start recorded/)).toBeNull();
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(screen.getByText('No start recorded (1)')).toBeVisible();
    expect(screen.queryByText(/Next visit/)).toBeNull();
  });
});
