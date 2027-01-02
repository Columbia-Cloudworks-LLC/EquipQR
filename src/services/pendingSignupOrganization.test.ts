import { beforeEach, describe, expect, it, vi } from 'vitest';

const maybeSingle = vi.fn();
const eq = vi.fn();
const select = vi.fn();
const update = vi.fn();
const from = vi.fn();

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (...args: unknown[]) => from(...args),
  },
}));

vi.mock('@/utils/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import {
  applyPendingSignupOrganizationName,
  clearPendingSignupOrganizationName,
  DEFAULT_PERSONAL_ORGANIZATION_NAME,
  PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY,
  setPendingSignupOrganizationName,
  takeGoogleSignupAcceptance,
} from './pendingSignupOrganization';

function mockQuery(result: { data: unknown; error: unknown }) {
  maybeSingle.mockResolvedValue(result);
  eq.mockReturnValue({ maybeSingle, eq });
  select.mockReturnValue({ eq });
  update.mockReturnValue({ eq });
  from.mockReturnValue({ select, update });
}

function storedPendingName(): string | null {
  const raw = sessionStorage.getItem(PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY);
  if (!raw) {
    return null;
  }
  return (JSON.parse(raw) as { name: string }).name;
}

function googleNewUser(id = 'user-1') {
  return {
    id,
    created_at: new Date().toISOString(),
    last_sign_in_at: new Date().toISOString(),
    app_metadata: { provider: 'google' },
  };
}

describe('pendingSignupOrganization', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
    mockQuery({ data: null, error: null });
  });

  it('consumes only the current, explicitly accepted policies for the new Google user', () => {
    setPendingSignupOrganizationName('Shop');
    expect(takeGoogleSignupAcceptance(googleNewUser())).toBe(false);
    setPendingSignupOrganizationName('Shop', true);
    expect(takeGoogleSignupAcceptance({ ...googleNewUser(), created_at: '2000-01-01' })).toBe(false);
    setPendingSignupOrganizationName('Shop', true);
    const serverTime = new Date(Date.now() - 120_000).toISOString();
    expect(takeGoogleSignupAcceptance({
      ...googleNewUser(), created_at: serverTime, last_sign_in_at: serverTime,
    })).toBe(true);
    expect(takeGoogleSignupAcceptance(googleNewUser())).toBe(false);
    expect(storedPendingName()).toBe('Shop');
  });

  it('ignores a signup from a previous policy version', () => {
    sessionStorage.setItem(PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY, JSON.stringify({
      startedAt: Date.now(), name: 'Shop', acceptedVersion: 'old',
    }));
    expect(takeGoogleSignupAcceptance(googleNewUser())).toBe(false);
  });

  it('stores and clears a trimmed organization name', () => {
    setPendingSignupOrganizationName('  Fleet Co  ');
    const stored = JSON.parse(
      sessionStorage.getItem(PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY) ?? '',
    ) as { name: string; startedAt: number };
    expect(stored.name).toBe('Fleet Co');
    expect(stored.startedAt).toEqual(expect.any(Number));
    expect(storedPendingName()).toBe('Fleet Co');

    setPendingSignupOrganizationName('   ');
    expect(storedPendingName()).toBeNull();
  });

  it('migrates a legacy plain-string pending name into a dated record', async () => {
    sessionStorage.setItem(PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY, 'Fleet Co');
    from.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: null, error: { message: 'boom' } }),
        }),
      }),
    }));
    await applyPendingSignupOrganizationName(googleNewUser());
    const stored = sessionStorage.getItem(PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY);
    expect(stored).toEqual(expect.any(String));
    expect(JSON.parse(stored ?? '')).toEqual({
      name: 'Fleet Co',
      startedAt: expect.any(Number),
    });
  });

  it('expires a pending name after the signup window', async () => {
    setPendingSignupOrganizationName('Fleet Co');
    const stored = JSON.parse(
      sessionStorage.getItem(PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY) ?? '',
    ) as { name: string; startedAt: number };
    sessionStorage.setItem(
      PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY,
      JSON.stringify({ ...stored, startedAt: Date.now() - 16 * 60 * 1000 }),
    );

    await applyPendingSignupOrganizationName(googleNewUser());

    expect(sessionStorage.getItem(PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY)).toBeNull();
  });

  it('renames a brand-new default personal organization', async () => {
    setPendingSignupOrganizationName('Fleet Co');
    const updateEq = vi.fn(() => ({
      select: () => ({
        maybeSingle: () => Promise.resolve({ data: { id: 'org-1' }, error: null }),
      }),
    }));
    const updateFn = vi.fn((_payload: { name: string; updated_at: string }) => ({ eq: updateEq }));
    from.mockImplementation((table: string) => {
      if (table === 'personal_organizations') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: { organization_id: 'org-1' }, error: null }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({
                data: {
                  id: 'org-1',
                  name: DEFAULT_PERSONAL_ORGANIZATION_NAME,
                  created_at: new Date().toISOString(),
                },
                error: null,
              }),
          }),
        }),
        update: updateFn,
      };
    });

    await applyPendingSignupOrganizationName(googleNewUser());

    expect(updateFn).toHaveBeenCalledTimes(1);
    expect(updateFn).toHaveBeenCalledWith({ name: 'Fleet Co', updated_at: expect.any(String) });
    expect(updateEq).toHaveBeenCalledWith('id', 'org-1');
    expect(storedPendingName()).toBeNull();
  });

  it('does not rename an already customized organization', async () => {
    setPendingSignupOrganizationName('Fleet Co');
    const updateFn = vi.fn();
    from.mockImplementation((table: string) => {
      if (table === 'personal_organizations') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: { organization_id: 'org-1' }, error: null }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({
                data: {
                  id: 'org-1',
                  name: 'Existing Fleet',
                  created_at: new Date().toISOString(),
                },
                error: null,
              }),
          }),
        }),
        update: updateFn,
      };
    });

    await applyPendingSignupOrganizationName(googleNewUser());

    expect(updateFn).not.toHaveBeenCalled();
    expect(storedPendingName()).toBeNull();
  });

  it('leaves the pending name in place when the personal org query fails', async () => {
    setPendingSignupOrganizationName('Fleet Co');
    from.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: null, error: { message: 'boom' } }),
        }),
      }),
    }));

    await applyPendingSignupOrganizationName(googleNewUser());

    expect(storedPendingName()).toBe('Fleet Co');
    clearPendingSignupOrganizationName();
    expect(storedPendingName()).toBeNull();
  });

  it('leaves the pending name in place when the rename updates zero rows', async () => {
    setPendingSignupOrganizationName('Fleet Co');
    from.mockImplementation((table: string) => {
      if (table === 'personal_organizations') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: { organization_id: 'org-1' }, error: null }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({
                data: {
                  id: 'org-1',
                  name: DEFAULT_PERSONAL_ORGANIZATION_NAME,
                  created_at: new Date().toISOString(),
                },
                error: null,
              }),
          }),
        }),
        update: () => ({
          eq: () => ({
            select: () => ({
              maybeSingle: () => Promise.resolve({ data: null, error: null }),
            }),
          }),
        }),
      };
    });

    await applyPendingSignupOrganizationName(googleNewUser());

    expect(storedPendingName()).toBe('Fleet Co');
  });

  it('clears a pending name for password or existing-user sign-in', async () => {
    setPendingSignupOrganizationName('Fleet Co');
    const updateFn = vi.fn();
    from.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: { organization_id: 'org-1' }, error: null }),
        }),
      }),
      update: updateFn,
    }));

    await applyPendingSignupOrganizationName({
      id: 'user-1',
      created_at: new Date().toISOString(),
      app_metadata: { provider: 'email' },
    });
    expect(updateFn).not.toHaveBeenCalled();
    expect(storedPendingName()).toBeNull();

    setPendingSignupOrganizationName('Fleet Co');
    await applyPendingSignupOrganizationName({
      id: 'user-1',
      created_at: new Date(Date.now() - 16 * 60 * 1000).toISOString(),
      app_metadata: { provider: 'google' },
    });
    expect(updateFn).not.toHaveBeenCalled();
    expect(storedPendingName()).toBeNull();
  });
});
