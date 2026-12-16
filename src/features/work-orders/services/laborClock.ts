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
