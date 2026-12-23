import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readStoredAuthSession } from '@/lib/offlineSession';
import { ensureActiveOfflineSession } from '@/services/offlineQueueSession';
import {
  clearOfflineBlobsForUser, loadOfflineImageFiles, OfflineBlobStoreError, stageOfflineImages,
} from '@/services/offlineBlobStore';
import { check } from '@vitest-harness/properties/check';

const { records, auth } = vi.hoisted(() => ({
  records: new Map<string, unknown>(),
  auth: { getSession: vi.fn(), refreshSession: vi.fn() },
}));

vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth } }));
vi.mock('@/utils/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('@/services/imageUploadService', () => ({ validateImageFile: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('idb-keyval', () => ({
  get: async (key: string) => records.get(key),
  set: async (key: string, value: unknown) => { records.set(key, value); },
  del: async (key: string) => { records.delete(key); },
  keys: async () => [...records.keys()],
  delMany: async (keys: string[]) => { for (const key of keys) records.delete(key); },
}));

afterEach(() => {
  records.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const id = fc.uuid({ version: 4 });

describe('Offline identities and attachments', () => {
  it('ignores broken JSON and incomplete session envelopes without an auth request', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://unit.example.invalid');
    let raw = '';
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => key === 'sb-unit-auth-token' ? raw : null,
    });
    auth.getSession.mockReset();
    await check(fc.tuple(id, fc.string({ maxLength: 48 })), ([userId, label]) => {
      const valid = { user: { id: userId, label }, access_token: 'unit-access', refresh_token: 'unit-refresh' };
      raw = JSON.stringify(valid);
      expect(readStoredAuthSession()).toEqual(valid);
      raw = raw.slice(0, -1);
      expect(readStoredAuthSession()).toBeNull();
      raw = JSON.stringify({ ...valid, user: { label } });
      expect(readStoredAuthSession()).toBeNull();
      raw = JSON.stringify({ ...valid, refresh_token: null });
      expect(readStoredAuthSession()).toBeNull();
    });
    expect(auth.getSession).not.toHaveBeenCalled();
  });

  it('blocks offline replay readiness on either form of session refresh failure', () =>
    check(fc.tuple(id, fc.constantFrom('present', 'renewed', 'rejected', 'unavailable')), async ([userId, mode]) => {
      const session = { user: { id: userId } };
      auth.getSession.mockReset().mockResolvedValue({ data: { session: mode === 'present' ? session : null } });
      auth.refreshSession.mockReset();
      if (mode === 'unavailable') auth.refreshSession.mockRejectedValue(new Error('unavailable'));
      else if (mode === 'rejected') auth.refreshSession.mockResolvedValue({ error: new Error('rejected') });
      else auth.refreshSession.mockResolvedValue({ data: { session }, error: null });
      expect(await ensureActiveOfflineSession(userId)).toBe(mode === 'present' || mode === 'renewed');
      expect(auth.refreshSession).toHaveBeenCalledTimes(mode === 'present' ? 0 : 1);
    }));

  it('scopes identical photo references by user and org, including per-user cleanup', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 0, 15));
    let reference = '';
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto), randomUUID: () => reference });
    await check(fc.tuple(id, id, id, fc.nat({ max: 255 })), async ([user, org, ref, byte]) => {
      records.clear();
      reference = ref;
      const peer = 'peer-' + user;
      const other = 'other-' + org;
      const file = (name: string) => new File([Uint8Array.of(byte)], name, { type: 'image/png' });
      const refs = await stageOfflineImages(user, org, [file('first.png')]);
      expect(refs).toEqual([ref]);
      await expect(loadOfflineImageFiles(user, other, refs)).rejects.toBeInstanceOf(OfflineBlobStoreError);
      await stageOfflineImages(user, other, [file('second.png')]);
      await stageOfflineImages(peer, org, [file('peer.png')]);
      expect((await loadOfflineImageFiles(user, org, refs))[0].name).toBe('first.png');
      expect((await loadOfflineImageFiles(user, other, refs))[0].name).toBe('second.png');
      await clearOfflineBlobsForUser(user);
      await expect(loadOfflineImageFiles(user, org, refs)).rejects.toBeInstanceOf(OfflineBlobStoreError);
      await expect(loadOfflineImageFiles(user, other, refs)).rejects.toBeInstanceOf(OfflineBlobStoreError);
      const [remaining] = await loadOfflineImageFiles(peer, org, refs);
      expect(remaining.name).toBe('peer.png');
      expect(new Uint8Array(await remaining.arrayBuffer())).toEqual(Uint8Array.of(byte));
    });
  });
});
