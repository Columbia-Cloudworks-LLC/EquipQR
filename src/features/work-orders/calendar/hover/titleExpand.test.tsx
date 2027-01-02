import { afterEach, describe, expect, it, vi } from 'vitest';
import { startTitleExpand } from '@/features/work-orders/calendar/hover/titleExpand';

function rect(
  left: number,
  width: number,
): DOMRect {
  return {
    x: left,
    y: 0,
    top: 0,
    left,
    right: left + width,
    bottom: 24,
    width,
    height: 24,
    toJSON: () => ({}),
  };
}

function mountChip(args: {
  titleClientWidth: number;
  titleScrollWidth: number;
  eventLeft: number;
  eventWidth: number;
  rootLeft?: number;
  rootWidth?: number;
}): { root: HTMLElement; eventEl: HTMLElement; title: HTMLElement } {
  const root = document.createElement('div');
  root.className = 'eq-work-order-calendar';
  root.innerHTML = `
    <a class="fc-event eq-cal-event eq-cal-chip" href="#">
      <div class="fc-event-main">
        <div class="fc-event-main-frame">
          <div class="fc-event-title-container">
            <div class="fc-event-title fc-sticky">Undercarriage Rebuild - Komatsu PC210 Unit 101</div>
          </div>
        </div>
      </div>
    </a>
  `;
  const eventEl = root.querySelector('.eq-cal-event') as HTMLElement;
  const title = root.querySelector('.fc-event-title') as HTMLElement;
  Object.defineProperty(title, 'clientWidth', { configurable: true, value: args.titleClientWidth });
  Object.defineProperty(title, 'scrollWidth', { configurable: true, value: args.titleScrollWidth });
  eventEl.getBoundingClientRect = () => rect(args.eventLeft, args.eventWidth);
  root.getBoundingClientRect = () => rect(args.rootLeft ?? 0, args.rootWidth ?? 800);
  document.body.appendChild(root);
  return { root, eventEl, title };
}

describe('startTitleExpand', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('does nothing when the title already fits', () => {
    const { eventEl } = mountChip({
      titleClientWidth: 160,
      titleScrollWidth: 160,
      eventLeft: 200,
      eventWidth: 168,
    });

    startTitleExpand(eventEl);

    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    expect(eventEl.style.width).toBe('');
    expect(eventEl.style.transform).toBe('');
  });

  it('reveals the full title without moving the chip into adjacent dates', () => {
    const { eventEl, title, root } = mountChip({
      titleClientWidth: 160,
      titleScrollWidth: 240,
      eventLeft: 300,
      eventWidth: 168,
    });

    root.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
    eventEl.getBoundingClientRect = () => new DOMRect(300, 100, 168, 24);
    const handle = startTitleExpand(eventEl);
    const tip = root.querySelector<HTMLElement>('[role="tooltip"]');
    expect(tip?.textContent).toBe(title.textContent);
    expect(tip?.style.top).toBe('130px');
    expect(eventEl.style.width).toBe('');
    expect(eventEl.style.transform).toBe('');
    expect(eventEl.contains(tip)).toBe(false);

    handle.stop();
    expect(root.querySelector('[role="tooltip"]')).toBeNull();
  });

  it('keeps the title inside the left boundary of the calendar', () => {
    const { eventEl, root } = mountChip({
      titleClientWidth: 80,
      titleScrollWidth: 200,
      eventLeft: 20,
      eventWidth: 88,
      rootLeft: 20,
      rootWidth: 400,
    });
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
    try {
      startTitleExpand(eventEl);
      expect(root.querySelector<HTMLElement>('[role="tooltip"]')?.style.left).toBe('0px');
    } finally {
      width.mockRestore();
    }
  });
});
