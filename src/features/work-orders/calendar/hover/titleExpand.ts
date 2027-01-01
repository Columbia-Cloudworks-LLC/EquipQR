export type TitleExpand = {
  readonly eventEl: HTMLElement;
  stop: () => void;
};

const TITLE_SELECTOR = '.eq-cal-event-title, .fc-event-title';

// Keep the event's hit area inside its day, even when the adjacent day also
// has an event. FullCalendar retains the complete title for assistive tech.
export function startTitleExpand(eventEl: HTMLElement): TitleExpand {
  const title = eventEl.querySelector<HTMLElement>(TITLE_SELECTOR);
  const root = eventEl.closest<HTMLElement>('.eq-work-order-calendar');
  const eventRect = eventEl.getBoundingClientRect();
  if (!title || !root || !eventRect.width || title.scrollWidth <= title.clientWidth + 1) {
    return { eventEl, stop: () => {} };
  }

  const tip = document.createElement('div');
  tip.className = 'eq-cal-title-tip';
  tip.setAttribute('role', 'tooltip');
  tip.textContent = title.textContent;
  root.appendChild(tip);

  const bounds = root.getBoundingClientRect();
  const center = eventRect.left - bounds.left + eventRect.width / 2;
  const left = Math.min(center - tip.offsetWidth / 2, bounds.width - tip.offsetWidth);
  const above = eventRect.top - tip.offsetHeight - 6;
  // Keep the day number above the event readable while the title is open.
  const below = eventRect.bottom + 6;
  const bottomLimit = Math.min(bounds.bottom, window.innerHeight - 48);
  const top = below + tip.offsetHeight <= bottomLimit || above < bounds.top ? below : above;
  tip.style.left = `${Math.max(0, left)}px`;
  tip.style.top = `${top - bounds.top}px`;

  return { eventEl, stop: () => tip.remove() };
}
