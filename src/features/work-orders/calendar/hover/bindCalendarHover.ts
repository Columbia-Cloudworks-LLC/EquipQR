import {
  classifyCalendarHover,
  createCueRect,
} from '@/features/work-orders/calendar/hover/hoverTarget';
import { startTitleExpand, type TitleExpand } from '@/features/work-orders/calendar/hover/titleExpand';

function hideCue(cue: HTMLElement | null): void {
  if (!cue) return;
  cue.hidden = true;
  cue.style.top = '';
  cue.style.left = '';
  cue.style.width = '';
  cue.style.height = '';
}

function showCue(cue: HTMLElement, rect: { top: number; left: number; width: number; height: number }): void {
  cue.hidden = false;
  cue.style.top = `${rect.top}px`;
  cue.style.left = `${rect.left}px`;
  cue.style.width = `${rect.width}px`;
  cue.style.height = `${rect.height}px`;
}

export function bindCalendarHover(root: HTMLElement, cue: HTMLElement | null): () => void {
  let expand: TitleExpand | null = null;
  let last: { target: EventTarget | null; x: number; y: number } | null = null;

  const stopExpand = () => {
    expand?.stop();
    expand = null;
  };

  const showTitle = (eventEl: HTMLElement) => {
    hideCue(cue);
    if (expand?.eventEl === eventEl || root.classList.contains('eq-cal-dragging')) return;
    stopExpand();
    expand = startTitleExpand(eventEl);
  };

  const sync = (target: EventTarget | null, x: number, y: number) => {
    last = { target, x, y };
    const kind = classifyCalendarHover(target, root, { clientX: x, clientY: y });
    if (kind.kind === 'event') {
      showTitle(kind.eventEl);
      return;
    }

    stopExpand();

    if (!cue) return;
    const rect = createCueRect(kind, root);
    if (rect) {
      showCue(cue, rect);
      return;
    }
    hideCue(cue);
  };

  const onPointer = (event: PointerEvent) => {
    sync(event.target, event.clientX, event.clientY);
  };

  const onFocus = (event: FocusEvent) => {
    last = null;
    const kind = classifyCalendarHover(event.target, root);
    if (kind.kind === 'event') showTitle(kind.eventEl);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') expand?.stop();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const kind = classifyCalendarHover(event.target, root, {
      clientX: event.clientX,
      clientY: event.clientY,
    });
    if (kind.kind === 'event') {
      root.classList.add('eq-cal-dragging');
      stopExpand();
    }
  };

  const onPointerUp = () => {
    if (!root.querySelector('.fc-event-dragging, .fc-event-mirror')) {
      root.classList.remove('eq-cal-dragging');
    }
  };

  const onLeave = (event: PointerEvent) => {
    if (event.relatedTarget instanceof Node && root.contains(event.relatedTarget)) return;
    last = null;
    stopExpand();
    hideCue(cue);
  };

  const onScroll = () => {
    if (!last) return;
    const stacked = document.elementFromPoint(last.x, last.y);
    sync(stacked ?? last.target, last.x, last.y);
  };

  hideCue(cue);
  root.addEventListener('focusin', onFocus);
  root.addEventListener('focusout', stopExpand);
  document.addEventListener('keydown', onKeyDown);
  root.addEventListener('pointermove', onPointer);
  root.addEventListener('pointerover', onPointer);
  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('pointerup', onPointerUp);
  root.addEventListener('pointercancel', onPointerUp);
  root.addEventListener('pointerleave', onLeave);
  root.addEventListener('scroll', onScroll, true);

  return () => {
    root.removeEventListener('focusin', onFocus);
    root.removeEventListener('focusout', stopExpand);
    document.removeEventListener('keydown', onKeyDown);
    root.removeEventListener('pointermove', onPointer);
    root.removeEventListener('pointerover', onPointer);
    root.removeEventListener('pointerdown', onPointerDown);
    root.removeEventListener('pointerup', onPointerUp);
    root.removeEventListener('pointercancel', onPointerUp);
    root.removeEventListener('pointerleave', onLeave);
    root.removeEventListener('scroll', onScroll, true);
    stopExpand();
    hideCue(cue);
  };
}
