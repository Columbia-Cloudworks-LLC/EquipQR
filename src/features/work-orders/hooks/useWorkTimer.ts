import { useEffect, useReducer } from 'react';
import { useWhenPreferenceStorageAllowed } from '@/contexts/CookieConsentContext';
import { getPreferenceLocalStorage } from '@/lib/cookieConsent';
import { elapsedMs, hasLegacyTimer, pauseClock, readClock, recoverLegacyTimer, timerEvent, timerKey, writeClock } from '../services/laborClock';

export function useWorkTimer(workOrderId?: string, organizationId?: string, userId?: string, enabled = true) {
  const key = timerKey(organizationId, userId, workOrderId);
  const [, refresh] = useReducer(value => value + 1, 0);
  const clock = readClock(key);
  const isRunning = clock?.startedAt != null;
  const elapsedSeconds = clock ? Math.floor(elapsedMs(clock, Date.now()) / 1000) : 0;
  const displayTime = [Math.floor(elapsedSeconds / 3600), Math.floor(elapsedSeconds / 60) % 60, elapsedSeconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');

  useWhenPreferenceStorageAllowed(() => {
    const pending = readClock(key);
    if (pending) writeClock(key, pending);
  });

  useEffect(() => {
    const tick = isRunning ? window.setInterval(refresh, 1000) : undefined;
    window.addEventListener(timerEvent, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      if (tick !== undefined) window.clearInterval(tick);
      window.removeEventListener(timerEvent, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [isRunning]);

  return {
    isRunning, displayTime, elapsedSeconds,
    entryId: clock?.id,
    canRecover: !!key && enabled && !clock && !!workOrderId && hasLegacyTimer(workOrderId),
    recover: () => enabled && !!workOrderId && recoverLegacyTimer(key, workOrderId),
    inMemory: !!clock && !getPreferenceLocalStorage(key),
    start() {
      if (!key || !enabled) return;
      const current = readClock(key);
      if (current?.startedAt != null) return;
      writeClock(key, { id: current?.id ?? crypto.randomUUID(), elapsedMs: current?.elapsedMs ?? 0, startedAt: Date.now() });
    },
    pause: () => pauseClock(key),
    reset() {
      if (clock && readClock(key)?.id === clock.id) writeClock(key, null);
    },
  };
}
