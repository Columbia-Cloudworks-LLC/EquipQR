import { beginSubmission } from '@/utils/replayKey';
import { get, set, del, keys } from 'idb-keyval';
import { z } from 'zod';
import { openText, sealText } from '@/lib/offlineCipher';
import { supabase } from '@/integrations/supabase/client';
import { deleteOfflineImageRefs, loadOfflineImageFiles } from '@/services/offlineBlobStore';
import { receipt, snapshot, type Payload, type Fields } from './model';

export const bucket = 'receipt-evidence';
export const files = (s?: string) => s?.split('|').filter(Boolean) ?? [];
export function deviceId() {
  const key = 'equipqr:receiving-device';
  const device = localStorage.getItem(key) ?? crypto.randomUUID();
  localStorage.setItem(key, device);
  return device;
}
type Operation = {
  action: 'receive' | 'count' | 'approve' | 'label' | 'transfer';
  params: Payload;
  tag: string;
  item?: string | null;
};
type Batch = { rows: { action: string; params: Payload; priorApproval?: string }[]; atomic: string };
const result = z.union([
  z.object({ saved: z.literal(true) }),
  z.object({ replayed: z.literal(true) }),
  z.object({ error: z.string() }),
]);

export async function runBatch(org: string, job: string, actions: Operation[], atomic = false) {
  const failures: string[] = [];
  // Each page commits independently. Pass a successful receipt event, never
  // an assumed balance or an automatic acknowledgment of a stock change.
  const approvals = new Map<string, string>();
  if (atomic && actions.length > 250) throw Error('Select at most 250 lots per PDF.');
  for (let i = 0; i < actions.length; i += 250) {
    const page = actions.slice(i, i + 250);
    const intents = page.map(({ action, params }) => beginSubmission(['receipt', org, job, action, params]));
    const rows = page.map(({ action, params, item }, n) => ({
      action,
      priorApproval: action === 'approve' && item ? approvals.get(item) : undefined,
      params: { request: intents[n].requestId, ...params },
    }));
    if (actions.length === 1) {
      await command(org, job, rows[0].action, rows[0].params);
      intents[0].acknowledge();
      return failures;
    }
    const response = await command(org, job, 'batch', { rows, atomic: String(atomic) });
    const results = z.array(result).length(rows.length).parse(response);
    results.forEach((r, n) => {
      intents[n].acknowledge();
      const { action, item, tag } = page[n];
      if ('error' in r) failures.push(tag + ' · ' + r.error);
      else if (action === 'approve' && item) approvals.set(item, rows[n].params.request);
    });
  }
  if (atomic && failures.length) throw Error(failures.join(', '));
  return failures;
}
export class ManifestRejected extends Error {}

export async function command(org: string, job: string, action: string, params: Payload | Batch = {}) {
  const { data, error } = await supabase.rpc('receive_inventory', {
    p_org: org,
    p_action: action,
    p_params: { job: job || null, request: crypto.randomUUID(), ...params },
  });
  if (action === 'manifest' && error?.code === 'P0001') throw new ManifestRejected(error.message);
  if (error) throw Error(error.message);
  return data;
}
export const scope = (user: string, org: string, job: string) =>
  'equipqr:receiving:' + user + ':' + org + ':' + job + ':';
export async function savePrivate(key: string, user: string, data: unknown) {
  await set(key, sealText(user, key, JSON.stringify(data)));
}
export async function readPrivate(key: string, user: string): Promise<unknown> {
  const raw = await get<string>(key);
  if (!raw) return undefined;
  return JSON.parse(openText(user, key, raw));
}
export async function getJob(user: string, org: string, job: string) {
  const key = 'equipqr:tq:' + user + ':' + org + '-v1-receiving-' + job;
  if (!navigator.onLine) {
    const cached = await readPrivate(key, user);
    if (!cached) throw Error('Open this job online before counting offline.');
    return snapshot.parse(cached);
  }
  const model = snapshot.parse(await command(org, job, 'read'));
  await savePrivate(key, user, model).catch(() => undefined);
  return model;
}

export const lineFields = z.record(z.string(), z.string());
export async function hasDrafts(user: string, org: string, job: string) {
  const prefix = scope(user, org, job) + 'draft:';
  return (await keys()).some((key) => typeof key === 'string' && key.startsWith(prefix));
}
export async function queued(user: string, org: string, job: string) {
  const prefix = scope(user, org, job) + 'outbox:';
  const addresses = (await keys()).filter(
    (key): key is string => typeof key === 'string' && key.startsWith(prefix)
  );
  return Promise.all(
    addresses.sort().map(async (key) => ({ key, line: lineFields.parse(await readPrivate(key, user)) }))
  );
}

export async function sendCount(user: string, org: string, job: string, line: Fields) {
  const { request, refs, device, ...input } = line;
  const images = files(refs);
  const names = images.map((id) => [org, job, user, id].join('/'));
  const blobs = await loadOfflineImageFiles(user, org, images);
  for (const [i, blob] of blobs.entries()) {
    const { error } = await supabase.storage.from(bucket).upload(names[i], blob, { upsert: false });
    if (error && !('statusCode' in error && String(error.statusCode) === '409')) throw Error(error.message);
  }
  const payload = receipt({ ...input, photos: [...files(input.photos), ...names].join('|') });
  await command(org, job, 'count', { ...payload, request, device });
}
export async function clearLine(user: string, org: string, key: string, line: Fields) {
  await del(key);
  await deleteOfflineImageRefs(user, org, files(line.refs));
}
