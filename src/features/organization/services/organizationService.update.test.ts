import { expect, it, vi } from 'vitest';
import { updateOrganization } from './organizationService';

const single = vi.hoisted(() => vi.fn());
vi.mock('@/services/imageUploadService', () => ({}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: () => ({
    update() { return this; },
    eq() { return this; },
    select() { return this; },
    single,
  }) },
}));

it('requires the correct organization and persisted GPS setting before reporting success', async () => {
  const enable = () => updateOrganization('shop', { scan_location_collection_enabled: true });
  for (const data of [null, { id: 'other', scan_location_collection_enabled: true },
    { id: 'shop', scan_location_collection_enabled: false }]) {
    single.mockResolvedValueOnce({ data, error: null });
    await expect(enable()).resolves.toBe(false);
  }
  single.mockResolvedValueOnce({ data: { id: 'shop', scan_location_collection_enabled: true }, error: null });
  await expect(enable()).resolves.toBe(true);
});
