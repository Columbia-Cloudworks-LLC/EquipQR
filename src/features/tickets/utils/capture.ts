import html2canvas from 'html2canvas-pro';
import {
  MAX_BOXES,
  MAX_FRAMES,
  MAX_REPLAY_MS,
  MAX_SCREENSHOT,
  uiLabels,
  type Replay,
  type ReplayFrame,
} from '../../../../supabase/functions/_shared/ticket-data';

const hidden =
  'input, textarea, select, [contenteditable], [data-private], [data-sensitive], .rr-block, .rr-mask, [data-report-ui]';
const excluded =
  'iframe, img, video, audio, picture, canvas, object, embed, script, svg:not(.lucide), [role="menu"]';

function mask(doc: Document) {
  const styles = doc.createElement('style');
  styles.textContent =
    '* { background-image:none!important; text-shadow:none!important; } *::before, *::after {content:none!important}';
  doc.head.append(styles);
  doc.querySelectorAll<HTMLElement>(hidden + ', ' + excluded).forEach((element) => {
    element.style.setProperty('visibility', 'hidden', 'important');
    element.style.setProperty('opacity', '0', 'important');
  });
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = node.textContent ?? '';
    if (!node.parentElement?.closest('script, style') && !uiLabels.includes(text.trim())) {
      node.textContent = text.replace(/\S/g, '•');
    }
    node = walker.nextNode();
  }
}

// html2canvas clones synchronously when called. Never attach an unmasked fallback.
export async function captureScreenshot(): Promise<string | null> {
  try {
    const canvas = await html2canvas(document.body, {
      scale: Math.min(1, 1440 / Math.max(innerWidth, innerHeight)),
      width: innerWidth,
      height: innerHeight,
      x: scrollX,
      y: scrollY,
      logging: false,
      imageTimeout: 1500,
      allowTaint: false,
      onclone: mask,
      ignoreElements: (element) => element.matches(excluded + ', [data-report-ui]'),
    });
    const data = canvas.toDataURL('image/jpeg', 0.78).split(',')[1];
    return data?.startsWith('/9j/') && data.length <= MAX_SCREENSHOT ? data : null;
  } catch {
    return null;
  }
}

function visibleControls(unit: (px: number) => number): number[][] {
  const controls = document.querySelectorAll(
    'h1,h2,h3,button,a,input,textarea,select,[role="button"],[role="alert"],[role="tab"]',
  );
  const boxes: number[][] = [];
  for (const el of controls) {
    if (boxes.length === MAX_BOXES) break;
    if (
      el.closest('[data-report-ui],[data-private],[data-sensitive],.rr-block,.rr-mask,[contenteditable]')
    )
      continue;
    const rect = el.getBoundingClientRect();
    if (
      rect.right <= 0 ||
      rect.bottom <= 0 ||
      rect.x >= innerWidth ||
      rect.y >= innerHeight ||
      !rect.width ||
      !rect.height ||
      getComputedStyle(el).visibility === 'hidden'
    )
      continue;
    const kind = el.matches('input,textarea,select')
      ? 2
      : el.matches('button,[role="button"]')
        ? 1
        : el.matches('a,[role="tab"]')
          ? 3
          : 0;
    const label = kind === 2 ? 0 : Math.max(0, uiLabels.indexOf(el.textContent?.trim() ?? ''));
    boxes.push([unit(rect.x), unit(rect.y), unit(rect.width), unit(rect.height), kind, label]);
  }
  return boxes;
}

export function recordSteps(onFinish: (replay: Replay) => void) {
  const start = performance.now();
  const elapsed = () => Math.min(MAX_REPLAY_MS, Math.round(performance.now() - start));
  const frames: ReplayFrame[] = [];
  const unit = (n: number) => Math.max(0, Math.min(4000, Math.round((n * 1000) / innerWidth)));
  const height = Math.max(1, unit(innerHeight));
  let point: number[] = [];
  let previous = '';
  let ended = false;
  const sample = () => {
    if (ended) return;
    const ms = elapsed();
    const boxes = visibleControls(unit);
    const layout = JSON.stringify([point, boxes]);
    if (layout !== previous && frames.length < MAX_FRAMES && (frames.at(-1)?.ms ?? -1) < ms) {
      frames.push({ ms, boxes, point });
      previous = layout;
    }
    point = [];
    if (frames.length === MAX_FRAMES || ms >= MAX_REPLAY_MS) finish();
  };
  function pointer(event: PointerEvent) {
    if (
      event.target instanceof Element &&
      !event.target.closest('[data-report-ui],.rr-block,[data-private]')
    ) {
      point = [unit(event.clientX), unit(event.clientY)];
      sample();
    }
  }
  function visibility() {
    if (document.hidden) finish();
  }
  function finish(discard = false) {
    if (ended) return;
    ended = true;
    clearInterval(timer);
    document.removeEventListener('pointerdown', pointer, true);
    document.removeEventListener('visibilitychange', visibility);
    if (!discard) onFinish({ duration: Math.max(1, elapsed()), frames, height });
  }
  const timer = window.setInterval(sample, 400);
  document.addEventListener('pointerdown', pointer, true);
  document.addEventListener('visibilitychange', visibility);
  sample();
  return finish;
}
