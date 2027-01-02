import { useEffect, useRef, useState } from 'react';
import { del } from 'idb-keyval';
import { z } from 'zod';
import { command, getJob, ManifestRejected, readPrivate, savePrivate, scope } from './client';
import { manifestDraft, snapshot, sourceRow, type SourceRow, type Snapshot, type Work } from './model';

export type Draft = z.infer<typeof manifestDraft>;
export type SavedSheet = Pick<Snapshot, 'revision' | 'draft' | 'remaining' | 'sheets'>;
export type Intake = { job: string; pending: number; saving: boolean; message: string };
const manifestWrite = z.object({
  request: z.string(), base: z.string().nullable(), draft: manifestDraft,
  remaining: z.number().int().nonnegative(), outcomes: z.array(sourceRow),
});
type ManifestWrite = z.infer<typeof manifestWrite>;
const localDraft = z.object({
  draft: manifestDraft, base: z.string().nullable(), revision: z.string(), attempt: manifestWrite.optional(),
});
// Normalize key order and defaults across a restore from device storage.
const draftValue = (draft: Draft, remaining: number) => JSON.stringify([manifestDraft.parse(draft), remaining]);

export function useManifestSync(
  w: Work,
  draft: Draft,
  pending: number,
  outcomes: SourceRow[],
  restore: (d: Draft) => void,
  notify?: (state: Intake) => void,
  onSaved?: (sheet: SavedSheet) => void
) {
  const { org, user, online } = w;
  const job = w.job.id;
  const key = scope(user, org, job) + 'manifest';
  const base = useRef(w.data.revision ?? null);
  const [ready, setReady] = useState(!notify);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const attempt = useRef<ManifestWrite | undefined>(undefined);
  const initial = useRef(draftValue(w.data.draft ?? draft, w.data.remaining ?? 0));
  const last = useRef(initial.current);
  const chain = useRef(Promise.resolve());
  const active = useRef('');
  const [saving, setSaving] = useState(false);
  const value = draftValue(draft, pending);
  useEffect(() => {
    if (!notify) return;
    let live = true;
    void readPrivate(key, user)
      .then((raw) => {
        if (!live) return;
        if (raw) {
          const stored = localDraft.parse(raw);
          if (stored.revision !== base.current) {
            restore(stored.draft);
            active.current = stored.revision;
            if (stored.attempt?.request !== base.current) {
              base.current = stored.base;
              attempt.current = stored.attempt;
            }
          }
        }
        setReady(true);
      })
      .catch(() => {
        if (live) setError('Cannot open this device’s manifest. Reopen the receipt before continuing.');
      });
    return () => {
      live = false;
    };
  }, [key, notify, restore, user]);
  useEffect(() => {
    if (!notify || !ready || (!active.current && value === last.current)) return;
    // Save locally immediately. Serialize server writes and coalesce edits made while one is running.
    const revision = crypto.randomUUID();
    active.current = revision;
    setSaving(true);
    setError('');
    const stored = { draft, revision, base: base.current, attempt: attempt.current };
    void savePrivate(key, user, stored).catch(() =>
      setError('Device save failed. Keep this tab open until synced.')
    );
    if (!online) return;
    const timer = window.setTimeout(() => {
      chain.current = chain.current
        .then(async () => {
          if (active.current !== revision) return;
          const send = async (write: ManifestWrite) => {
            const response = await command(org, job, 'manifest', write).catch((error: unknown) => {
              // A validation failure rolled back. Allow the next edit to correct it.
              if (error instanceof ManifestRejected) attempt.current = undefined;
              throw error;
            });
            const summary = snapshot.pick({ sheets: true }).parse(response);
            base.current = write.request;
            last.current = draftValue(write.draft, write.remaining);
            attempt.current = undefined;
            onSaved?.({ revision: write.request, draft: write.draft, remaining: write.remaining, ...summary });
          };

          // A lost response leaves two possibilities. Replaying the identical
          // operation either commits it or confirms its existing revision.
          if (attempt.current) await send(attempt.current);
          if (active.current !== revision) return;
          if (value !== last.current) {
            const write = { request: revision, base: base.current, draft, remaining: pending, outcomes };
            attempt.current = write;
            await savePrivate(key, user, { draft, revision, base: write.base, attempt: write });
            await send(write);
          }
          if (active.current === revision) {
            active.current = '';
            setSaving(false);
            setError('');
            await del(key);
          }
        })
        .catch((e) => setError(e instanceof Error ? e.message : 'Manifest sync failed.'));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [draft, job, key, notify, onSaved, online, org, outcomes, pending, ready, retry, user, value]);
  useEffect(() => {
    notify?.({ job, pending, saving: !ready || saving, message: error });
  }, [job, notify, pending, ready, saving, error]);
  const loadSaved = async () => {
    if (
      !online ||
      !window.confirm(
        'Replace this device’s unsynced edits with the saved manifest? Copy any changes you want to keep first.'
      )
    )
      return;
    const current = await getJob(user, org, job);
    const saved = current.draft ?? {
      text: '',
      mapping: {},
      accepted: {},
      posted: {},
      reasons: {},
      errors: [],
    };
    await del(key);
    active.current = '';
    attempt.current = undefined;
    base.current = current.revision ?? null;
    last.current = draftValue(saved, current.remaining ?? 0);
    setSaving(false);
    setError('');
    restore(saved);
    onSaved?.({ revision: base.current, draft: saved, remaining: current.remaining });
    await w.refresh();
  };
  return { ready, saving, error, loadSaved, retry: () => setRetry((n) => n + 1) };
}
