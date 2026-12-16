import {
  getPreferenceLocalStorage, removePreferenceLocalStorage, setPreferenceLocalStorage,
} from '@/lib/cookieConsent';

export type LaborClock = { id: string; startedAt: number | null; elapsedMs: number };

// No rates or notes on the device. Without preference consent keep elapsed time
// in this document only, including navigation between tickets.
const memory = new Map<string, LaborClock>();
export const timerEvent = 'equipqr:work-timer-changed';

export function timerKey(orgId?: string, userId?: string, orderId?: string) {
  return orgId && userId && orderId ? `eqr_work_timer_${orgId}:${userId}:${orderId}` : '';
}

export function readClock(key: string): LaborClock | null {
  if (!key) return null;
  const raw = getPreferenceLocalStorage(key);
  if (raw) {
    try {
      const clock: LaborClock = JSON.parse(raw);
      if (typeof clock.id === 'string' && Number.isFinite(clock.elapsedMs) && clock.elapsedMs >= 0 &&
          (clock.startedAt === null || Number.isFinite(clock.startedAt))) return clock;
    } catch {
      // An interrupted storage write must not block a work order.
    }
  }
  return memory.get(key) ?? null;
}

export function writeClock(key: string, clock: LaborClock | null) {
  if (!key) return;
  if (!clock) {
    memory.delete(key);
    removePreferenceLocalStorage(key);
  } else if (setPreferenceLocalStorage(key, JSON.stringify(clock))) {
    memory.delete(key);
  } else {
    removePreferenceLocalStorage(key);
    memory.set(key, clock);
  }
  window.dispatchEvent(new Event(timerEvent));
}

export function elapsedMs(clock: LaborClock, now: number) {
  return clock.elapsedMs + (clock.startedAt === null ? 0 : Math.max(0, now - clock.startedAt));
}

export function pauseClock(key: string) {
  const clock = readClock(key);
  if (!clock || clock.startedAt === null) return clock;
  const paused = { ...clock, elapsedMs: elapsedMs(clock, Date.now()), startedAt: null };
  writeClock(key, paused);
  return paused;
}

// Earlier versions recorded the ticket but no user or organization. A shared
// browser must never assign that time to whichever user opens the ticket first.
function legacyTimer(workOrderId: string) {
  const legacyKey = 'eqr_work_timer_' + workOrderId;
  const raw = getPreferenceLocalStorage(legacyKey);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (value?.workOrderId !== workOrderId || typeof value.isRunning !== 'boolean' ||
        !Number.isSafeInteger(value.accumulatedSeconds) || value.accumulatedSeconds < 0 ||
        (value.isRunning && (!Number.isSafeInteger(value.startTime) || value.startTime <= 0))) return null;
    const elapsed = value.accumulatedSeconds * 1000 + (value.isRunning ? Math.max(0, Date.now() - value.startTime) : 0);
    return Number.isSafeInteger(elapsed) && elapsed > 0 ? { legacyKey, elapsed, raw } : null;
  } catch {
    return null;
  }
}

export function hasLegacyTimer(workOrderId: string) {
  return legacyTimer(workOrderId) !== null;
}

/** Call only after the user confirms ownership. Never replace a scoped clock. */
export function recoverLegacyTimer(key: string, workOrderId: string) {
  if (!key || readClock(key) || !key.endsWith(':' + workOrderId)) return false;
  const previous = legacyTimer(workOrderId);
  if (!previous) return false;
  const restored: LaborClock = { id: crypto.randomUUID(), startedAt: null, elapsedMs: previous.elapsed };
  if (!setPreferenceLocalStorage(key, JSON.stringify(restored))) return false;
  if (readClock(key)?.id !== restored.id) return false;
  if (getPreferenceLocalStorage(previous.legacyKey) === previous.raw) {
    removePreferenceLocalStorage(previous.legacyKey);
  }
  window.dispatchEvent(new Event(timerEvent));
  return true;
}
