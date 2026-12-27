import { useCallback, useEffect, useRef, useState } from 'react';
import { saveSlip } from './api';
import type { Paper, Slip } from './contract';

export function useSlipDraft(org: string, initial: Slip, onSaved: (slip: Slip) => void) {
  const [slip, setSlip] = useState(initial);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(initial.paper);
  const current = useRef(initial);
  const previous = useRef(initial.paper);
  const inFlight = useRef<Promise<void> | undefined>(undefined);
  const discard = useRef(false);
  const dirty = saved !== slip.paper;

  const replace = useCallback(
    (record: Slip) => {
      current.current = record;
      previous.current = record.paper;
      setSlip(record);
      setSaved(record.paper);
      setError('');
      onSaved(record);
    },
    [onSaved],
  );

  function patch(fields: Partial<Paper>) {
    const base = current.current;
    const updated = { ...base, paper: { ...base.paper, ...fields } };
    current.current = updated;
    setSlip(updated);
    setError('');
  }

  // A save may finish after more keystrokes. Use its server revision with the
  // newer edits, and drain the queue before review, switching slips or posting.
  const flush = useCallback(async () => {
    while (current.current.paper !== previous.current) {
      if (!inFlight.current) {
        const { id, revision, paper } = current.current;
        inFlight.current = saveSlip(org, id, revision, paper)
          .then((result) => {
            const pending = current.current.paper;
            const updated = pending === paper ? result : { ...result, paper: pending };
            current.current = updated;
            previous.current = result.paper;
            setSlip(updated);
            setSaved(result.paper);
            setError('');
            onSaved(result);
          })
          .catch((cause: unknown) => {
            setError(cause instanceof Error ? cause.message : 'Check your connection and retry.');
            throw cause;
          })
          .finally(() => {
            inFlight.current = undefined;
          });
      }
      await inFlight.current;
    }
    return current.current;
  }, [org, onSaved]);

  useEffect(() => {
    if (!dirty || error) return;
    const timer = window.setTimeout(() => {
      void flush().catch(() => undefined);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [dirty, error, flush, slip.paper]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // A link elsewhere in the dashboard can unmount the editor before debounce.
  // Drain only this slip's queue. An explicit discard must never trigger a save.
  useEffect(
    () => () => {
      if (!discard.current) void flush().catch(() => undefined);
    },
    [flush],
  );
  function discardChanges() {
    discard.current = true;
  }
  return { slip, patch, dirty, flush, error, replace, saved, discardChanges };
}
