import { expect, it, vi } from 'vitest';
import { activateOfflineAccount } from './offlineAccount';

const mocks = vi.hoisted(() => ({
  unlock: vi.fn(async () => true), lock: vi.fn(), forget: vi.fn(),
  keys: vi.fn(async (): Promise<string[]> => []),
}));

vi.mock('idb-keyval', () => ({ keys: mocks.keys, delMany: vi.fn() }));
vi.mock('./offlineKeys', () => ({
  unlockOfflineStorage: mocks.unlock, lockOfflineStorage: mocks.lock, forgetOfflineKey: mocks.forget,
}));
vi.mock('@/services/offlineBlobStore', () => ({ protectLegacyPhotos: vi.fn(), clearOfflineBlobsForUser: vi.fn() }));
vi.mock('@/services/offlineQueueService', () => ({ OfflineQueueService: vi.fn() }));

it('locks a failed preparation and shares the next retry without deleting pending data', async () => {
  mocks.keys.mockRejectedValueOnce(new Error('Temporary storage failure'));
  await expect(activateOfflineAccount('a')).rejects.toThrow('Temporary storage failure');
  expect(mocks.lock).toHaveBeenCalledTimes(2);
  const retry = activateOfflineAccount('a');
  expect(activateOfflineAccount('a')).toBe(retry);
  await retry;
  expect(mocks.unlock).toHaveBeenCalledTimes(2);
  expect(mocks.forget).not.toHaveBeenCalled();
  await activateOfflineAccount(null);
});
