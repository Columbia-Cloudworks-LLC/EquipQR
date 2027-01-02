import { useEffect, useRef, useState } from 'react';
import { parseEquipQRTarget } from '@/utils/qr';
import { command } from './client';
import { tagPath } from './printing';
import type { Lot, Sticker, Work } from './model';

export const current = (l: Lot): Sticker[] =>
  l.stickers ??
  (l.copies ? [{ copy: l.copies, bin: l.bin, qty: l.qty, purpose: 'HOLD', state: l.label }] : []);

type Placement = { lot: Lot; sticker: Sticker; bin: string; path: string };
export function usePlacement(w: Work, location: string, scan: (code: string) => void) {
  const [feedback, setFeedback] = useState('');
  const [pending, setPending] = useState(0);
  const [rejected, setRejected] = useState<Record<string, string>>({});
  const queue = useRef<Placement[]>([]);
  const running = useRef(false);
  const saved = useRef(new Set<string>());
  const reject = (key: string, message: string) => setRejected((prev) => ({ ...prev, [key]: message }));
  const dismiss = (key: string) =>
    setRejected((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  useEffect(() => {
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);

  const drain = async () => {
    const versions = new Map<string, number>();
    try {
      do {
        while (queue.current.length) {
          const { lot, sticker, bin, path } = queue.current[0];
          const version = versions.get(lot.id) ?? lot.version;
          try {
            await command(w.org, w.job.id, 'label', {
              id: lot.id,
              version,
              copy: sticker.copy,
              label: 'place',
              scan: lot.id,
              bin,
            });
            versions.set(lot.id, version + 1);
            saved.current.add(path);
            dismiss(path);
            setFeedback('Verified ' + lot.tag + ' · ' + sticker.purpose + ' in ' + bin);
          } catch (e) {
            reject(
              path,
              lot.tag +
                ' #' +
                sticker.copy +
                ' · ' +
                (e instanceof Error ? e.message : 'Save failed') +
                ' · rescan'
            );
          }
          queue.current.shift();
          setPending(queue.current.length);
        }
        // Scans may continue while the server snapshot is being refreshed.
        await w.refresh();
      } while (queue.current.length);
    } finally {
      for (const { lot, path } of queue.current) reject(path, lot.tag + ' · refresh failed, rescan');
      queue.current = [];
      setPending(0);
      running.current = false;
    }
  };
  const place = (code: string) => {
    const target = parseEquipQRTarget(code.trim());
    if (
      !target.ok ||
      target.kind !== 'receiving' ||
      new URL(target.path, window.location.origin).searchParams.has('bin')
    ) {
      scan(code);
      setFeedback('Check the destination bin before scanning stickers.');
      return;
    }
    const path = target.path;
    const id = new URL(path, window.location.origin).searchParams.get('lot');
    const lot = w.data.lots.find((l) => l.id === id);
    const sticker = lot && current(lot).find((s) => tagPath(w.job.id, lot.id, s.copy) === path);
    const tag = lot ? lot.tag + ' #' + (sticker?.copy ?? '?') : 'Unknown sticker';
    if (
      !lot ||
      !sticker ||
      sticker.state === 'verified' ||
      saved.current.has(path) ||
      queue.current.some((s) => s.path === path)
    ) {
      reject('duplicate:' + path, tag + ' · already scanned, unknown or superseded sticker');
      return;
    }
    if (location !== sticker.bin) {
      reject(path, tag + ' · wrong bin. Scan ' + sticker.bin + ' and retry.');
      return;
    }
    if (!w.online || (w.busy && !running.current)) {
      reject(path, tag + ' · wait for a connection or the current operation, then rescan.');
      return;
    }
    queue.current.push({ lot, sticker, bin: location, path });
    setPending(queue.current.length);
    if (!running.current) {
      running.current = true;
      void w.run(drain);
    }
  };
  const verified = w.data.lots
    .flatMap(current)
    .filter((s) => s.bin === location && s.state === 'verified').length;
  return { place, feedback, pending, rejected, dismiss, verified };
}
