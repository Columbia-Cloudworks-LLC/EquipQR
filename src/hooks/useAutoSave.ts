import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { logger } from '@/utils/logger';

type SaveTrigger = 'text' | 'selection' | 'manual';

interface UseAutoSaveOptions {
  onSave: (isCurrent: () => boolean) => Promise<void>;
  scopeKey: string;
  textDelay?: number;
  selectionDelay?: number;
  enabled?: boolean;
}

export const useAutoSave = ({
  onSave,
  scopeKey,
  textDelay = 8000,
  selectionDelay = 1000,
  enabled = true,
}: UseAutoSaveOptions) => {
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inFlight = useRef<Promise<void> | undefined>(undefined);
  const revision = useRef(0);
  const committedSave = useRef(onSave);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastSaved, setLastSaved] = useState<Date>();

  // Change handlers schedule work before React has committed the new draft.
  useLayoutEffect(() => { committedSave.current = onSave; }, [onSave]);

  // Manual saves and completion must wait for any write already sent.
  const invalidate = useCallback(() => {
    revision.current++;
    clearTimeout(timeout.current);
    timeout.current = undefined;
    return inFlight.current;
  }, []);

  const cancelAutoSave = useCallback(() => {
    setStatus('idle');
    return invalidate();
  }, [invalidate]);

  useLayoutEffect(() => {
    setStatus('idle');
    setLastSaved(undefined);
    return () => { invalidate(); };
  }, [scopeKey, enabled, invalidate]);

  const triggerAutoSave = useCallback((trigger: SaveTrigger = 'text') => {
    if (!enabled) return;
    const scheduled = ++revision.current;
    const isCurrent = () => scheduled === revision.current;
    clearTimeout(timeout.current);
    setStatus('saving');

    timeout.current = setTimeout(async () => {
      // More edits may arrive while waiting. Only the newest timer may start a write.
      if (inFlight.current) await inFlight.current;
      if (!isCurrent()) return;

      const save = async () => {
        try {
          await committedSave.current(isCurrent);
          if (!isCurrent()) return;
          setStatus('saved');
          setLastSaved(new Date());
        } catch (error) {
          if (isCurrent()) setStatus('error');
          if (import.meta.env.DEV) logger.warn('Auto-save failed', error);
        }
      };

      // Release the slot before waking any timers or completion handlers waiting on it.
      inFlight.current = save().finally(() => {
        inFlight.current = undefined;
      });
    }, trigger === 'text' ? textDelay : selectionDelay);
  }, [enabled, textDelay, selectionDelay]);

  return { triggerAutoSave, cancelAutoSave, status, lastSaved };
};