/* eslint-disable no-console */
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { AuthProvider, AuthContext } from './AuthContext';
import type { User, Session, AuthError } from '@supabase/supabase-js';
import { ACCEPTANCE_VERSION } from '@/lib/legalPolicyVersions';
import { PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY } from '@/services/pendingSignupOrganization';

// Mock Supabase
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      onAuthStateChange: vi.fn(),
      getSession: vi.fn(),
      signUp: vi.fn(),
      signInWithPassword: vi.fn(),
      signInWithOAuth: vi.fn(),
      signOut: vi.fn(),
    },
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
    from: vi.fn(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
        }),
      }),
      update: () => ({
        eq: () => Promise.resolve({ error: null }),
      }),
    })),
  },
}));

// Import the mocked module
import { supabase } from '@/integrations/supabase/client';

// Mock data
const mockUser: User = {
  id: 'user-1',
  email: 'test@example.com',
  aud: 'authenticated',
  created_at: '2024-01-01T00:00:00Z',
  app_metadata: {},
  user_metadata: { name: 'Test User' },
};

const mockSession: Session = {
  access_token: 'access-token',
  refresh_token: 'refresh-token',
  expires_in: 3600,
  token_type: 'bearer',
  user: mockUser,
};

describe('AuthContext', () => {
  let mockSubscription: { unsubscribe: () => void; id: string; callback: () => void };
  let authStateChangeCallback: Parameters<typeof supabase.auth.onAuthStateChange>[0];
  /** Session emitted on INITIAL_SESSION (mirrors SDK bootstrap after storage init). */
  let initialSession: Session | null;

  beforeEach(() => {
    vi.useFakeTimers();
    initialSession = null;
    
    mockSubscription = { 
      unsubscribe: vi.fn(),
      id: 'mock-subscription',
      callback: vi.fn()
    };
    
    vi.mocked(supabase.auth.onAuthStateChange).mockImplementation((callback) => {
      authStateChangeCallback = callback;
      // Supabase emits INITIAL_SESSION after initializePromise — async, not sync.
      void Promise.resolve().then(() => {
        callback('INITIAL_SESSION', initialSession);
      });
      return { data: { subscription: mockSubscription } };
    });
    
    // getSession remains for deferred admin-grants path on SIGNED_IN only.
    vi.mocked(supabase.auth.getSession).mockImplementation(() => 
      Promise.resolve({
        data: { session: null },
        error: null,
      })
    );
    
    vi.mocked(supabase.auth.signUp).mockImplementation(() => 
      Promise.resolve({ 
        data: { user: null, session: null },
        error: null 
      })
    );
    vi.mocked(supabase.auth.signInWithPassword).mockImplementation(() => 
      Promise.resolve({ 
        data: { user: mockUser, session: mockSession },
        error: null 
      })
    );
    vi.mocked(supabase.auth.signInWithOAuth).mockImplementation(() => 
      Promise.resolve({ 
        data: { provider: 'google' as const, url: 'https://accounts.example.com/oauth' },
        error: null 
      })
    );
    vi.mocked(supabase.auth.signOut).mockImplementation(() => 
      Promise.resolve({ error: null })
    );
    
    // Mock sessionStorage
    Object.defineProperty(window, 'sessionStorage', {
      value: {
        getItem: vi.fn(),
        setItem: vi.fn(),
        removeItem: vi.fn(),
        clear: vi.fn(),
      },
      writable: true,
    });

    // Mock window.location
    const locationMock = {
      origin: 'http://localhost:3000',
      href: 'http://localhost:3000',
      assign: vi.fn((url: string) => {
        locationMock.href = url;
      }),
    };
    Object.defineProperty(window, 'location', {
      value: locationMock,
      writable: true,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  const createWrapper = () => ({ children }: { children: React.ReactNode }) => (
    <AuthProvider>{children}</AuthProvider>
  );

  const renderAuthHook = () =>
    renderHook(() => React.useContext(AuthContext), { wrapper: createWrapper() });

  const flushAuthTimers = async () => {
    await act(async () => {
      await vi.runAllTimersAsync();
    });
  };

  it('should initialize with loading state', () => {
    const { result } = renderAuthHook();

    expect(result.current?.isLoading).toBe(true);
    expect(result.current?.user).toBe(null);
    expect(result.current?.session).toBe(null);
  });

  it('should set user and session on INITIAL_SESSION bootstrap', async () => {
    initialSession = mockSession;

    const { result } = renderAuthHook();

    // Wait for INITIAL_SESSION microtask from onAuthStateChange
    await flushAuthTimers();

    expect(result.current?.isLoading).toBe(false);
    expect(result.current?.user).toEqual(mockUser);
    expect(result.current?.session).toEqual(mockSession);
    expect(vi.mocked(supabase.auth.getSession)).not.toHaveBeenCalled();
  });

  describe('with no connection', () => {
    const storageKey = 'sb-projectref-auth-token';

    beforeEach(() => {
      vi.stubEnv('VITE_SUPABASE_URL', 'https://projectref.supabase.co');
      localStorage.setItem(storageKey, JSON.stringify({ ...mockSession, expires_at: 1 }));
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      localStorage.removeItem(storageKey);
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    });

    it('keeps the user signed in when the SDK reports no session but one is still stored', async () => {
      // The SDK cannot refresh an expired token offline, so INITIAL_SESSION is null.
      initialSession = null;

      const { result } = renderAuthHook();
      await flushAuthTimers();

      expect(result.current?.isLoading).toBe(false);
      expect(result.current?.user?.id).toBe(mockUser.id);
    });

    it('does not wait for the SDK when the browser is offline', () => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      vi.mocked(supabase.auth.onAuthStateChange).mockImplementation((callback) => {
        authStateChangeCallback = callback;
        // The SDK is still retrying the refresh: no event yet.
        return { data: { subscription: mockSubscription } };
      });

      const { result } = renderAuthHook();

      expect(result.current?.isLoading).toBe(false);
      expect(result.current?.user?.id).toBe(mockUser.id);
    });

    it('signs the user out when the SDK removed the stored session', async () => {
      localStorage.removeItem(storageKey);
      initialSession = null;

      const { result } = renderAuthHook();
      await flushAuthTimers();

      expect(result.current?.user).toBe(null);
    });

    it('still signs out on an explicit SIGNED_OUT while a session is stored', async () => {
      initialSession = mockSession;
      const { result } = renderAuthHook();
      await flushAuthTimers();

      await act(async () => {
        authStateChangeCallback('SIGNED_OUT', null);
      });

      expect(result.current?.user).toBe(null);
    });
  });

  it('should not call getSession on mount for bootstrap', async () => {
    const { result } = renderAuthHook();

    await flushAuthTimers();

    expect(result.current?.isLoading).toBe(false);
    expect(vi.mocked(supabase.auth.getSession)).not.toHaveBeenCalled();
  });

  it('clears loading after bootstrap timeout when INITIAL_SESSION never fires', async () => {
    vi.mocked(supabase.auth.onAuthStateChange).mockImplementation((callback) => {
      authStateChangeCallback = callback;
      // Intentionally omit INITIAL_SESSION to simulate storage/init failure.
      return { data: { subscription: mockSubscription } };
    });

    const { result } = renderAuthHook();
    expect(result.current?.isLoading).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(8_000);
    });

    expect(result.current?.isLoading).toBe(false);
    expect(vi.mocked(supabase.auth.getSession)).not.toHaveBeenCalled();
  });

  it('should handle sign-in auth state change', async () => {
    const { result } = renderAuthHook();

    // Wait for initial load
    await flushAuthTimers();

    expect(result.current?.isLoading).toBe(false);

    act(() => {
      authStateChangeCallback('SIGNED_IN', mockSession);
    });

    expect(result.current?.user).toEqual(mockUser);
    expect(result.current?.session).toEqual(mockSession);
  });

  it('keeps the current user when the SDK still returns a session after local sign-out', async () => {
    initialSession = mockSession;
    const { result } = renderAuthHook();
    await flushAuthTimers();
    vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({ data: { session: mockSession }, error: null });
    await expect(result.current!.signOut({ scope: 'local' })).rejects.toThrow(/session/i);
    expect(result.current?.user).toEqual(mockUser);
    expect(window.sessionStorage.removeItem).not.toHaveBeenCalledWith('pendingRedirect');
  });

  it('does not clear the current user if local session confirmation fails', async () => {
    initialSession = mockSession;
    const { result } = renderAuthHook();
    await flushAuthTimers();
    vi.mocked(supabase.auth.getSession).mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(result.current!.signOut({ scope: 'local' })).rejects.toThrow('storage unavailable');
    expect(result.current?.session).toEqual(mockSession);
  });

  it('keeps the recovery session visible if Supabase cannot sign out', async () => {
    const { result } = renderAuthHook();
    await flushAuthTimers();
    act(() => { authStateChangeCallback('PASSWORD_RECOVERY', mockSession); });
    vi.mocked(supabase.auth.signOut).mockRejectedValueOnce(new Error('offline'));
    await expect(result.current!.signOut()).rejects.toThrow('offline');
    expect(result.current?.recoveringPassword).toBe(true);
  });

  it('limits the recovery form to the session that received the recovery event', async () => {
    const { result } = renderAuthHook();
    await flushAuthTimers();
    act(() => { authStateChangeCallback('PASSWORD_RECOVERY', mockSession); });
    expect(result.current?.recoveringPassword).toBe(true);
    act(() => { authStateChangeCallback('SIGNED_OUT', null); });
    expect(result.current?.recoveringPassword).toBe(false);
    act(() => { authStateChangeCallback('SIGNED_IN', mockSession); });
    expect(result.current?.recoveringPassword).toBe(false);
  });

  it('prompts when Google login creates an account without a signup agreement', async () => {
    const { result } = renderAuthHook();
    await flushAuthTimers();
    const now = new Date().toISOString();
    const user = { ...mockUser, app_metadata: { provider: 'google' }, created_at: now, last_sign_in_at: now };
    act(() => { authStateChangeCallback('SIGNED_IN', { ...mockSession, user }); });
    expect(result.current?.reviewGoogleTerms).toBe(true);
  });

  it('checks an interrupted Google signup even when the next sign-in is later', async () => {
    const path = window.location.pathname;
    window.location.pathname = '/auth';
    try {
      const { result } = renderAuthHook();
      await flushAuthTimers();
      const user = { ...mockUser, app_metadata: { provider: 'google' }, last_sign_in_at: new Date().toISOString() };
      act(() => { authStateChangeCallback('SIGNED_IN', { ...mockSession, user }); });
      expect(result.current?.reviewGoogleTerms).toBe(true);
      act(() => { result.current?.finishGoogleTermsReview?.(user.id); });
      expect(result.current?.reviewGoogleTerms).toBe(false);
    } finally {
      window.location.pathname = path;
    }
  });

  it('leaves the pending redirect for the route after sign-in', async () => {
    const mockRedirectUrl = 'http://localhost:3000/equipment/123';
    
    window.sessionStorage.getItem = vi.fn().mockReturnValue(mockRedirectUrl);
    window.sessionStorage.removeItem = vi.fn();

    const { result } = renderAuthHook();

    // Wait for initial load
    await flushAuthTimers();

    expect(result.current?.isLoading).toBe(false);

    act(() => {
      authStateChangeCallback('SIGNED_IN', mockSession);
    });

    // Fast-forward timers to trigger timeout
    act(() => {
      vi.runAllTimers();
    });

    expect(window.sessionStorage.removeItem).not.toHaveBeenCalledWith('pendingRedirect');
  });

  it('should handle token refresh without triggering redirect', async () => {
    const { result } = renderAuthHook();

    // Wait for initial load
    await flushAuthTimers();

    expect(result.current?.isLoading).toBe(false);

    act(() => {
      authStateChangeCallback('TOKEN_REFRESHED', mockSession);
    });

    expect(result.current?.user).toEqual(mockUser);
    expect(result.current?.session).toEqual(mockSession);
    expect(window.sessionStorage.getItem).not.toHaveBeenCalled();
  });

  it('should handle sign up', async () => {
    const { result } = renderAuthHook();

    // Wait for initial load
    await flushAuthTimers();

    expect(result.current?.isLoading).toBe(false);

    let signUpResult;
    await act(async () => {
      signUpResult = await result.current!.signUp('test@example.com', 'password', 'Test User');
    });

    expect(vi.mocked(supabase.auth.signUp)).toHaveBeenCalledWith({
      email: 'test@example.com',
      password: 'password',
      options: {
        emailRedirectTo: 'http://localhost:3000/',
        data: {
          name: 'Test User'
        }
      }
    });
    expect(signUpResult).toEqual({ error: null });
  });

  it('should reject empty/whitespace signup names and trim valid name/email', async () => {
    const { result } = renderAuthHook();
    await flushAuthTimers();

    let whitespaceResult;
    await act(async () => {
      whitespaceResult = await result.current!.signUp('  test@example.com  ', 'password', '  ');
    });
    expect(whitespaceResult).toEqual({ error: new Error('Full name is required') });
    expect(vi.mocked(supabase.auth.signUp)).not.toHaveBeenCalled();

    let emptyResult;
    await act(async () => {
      emptyResult = await result.current!.signUp('test@example.com', 'password', '');
    });
    expect(emptyResult).toEqual({ error: new Error('Full name is required') });
    expect(vi.mocked(supabase.auth.signUp)).not.toHaveBeenCalled();

    await act(async () => {
      await result.current!.signUp('  ada@example.com  ', 'password', '  Ada Lovelace  ');
    });
    expect(vi.mocked(supabase.auth.signUp)).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'ada@example.com',
        options: expect.objectContaining({
          data: { name: 'Ada Lovelace' },
        }),
      }),
    );
  });

  it('should handle sign in', async () => {
    const { result } = renderAuthHook();

    // Wait for initial load
    await flushAuthTimers();

    expect(result.current?.isLoading).toBe(false);

    let signInResult;
    await act(async () => {
      signInResult = await result.current!.signIn('test@example.com', 'password');
    });

    expect(vi.mocked(supabase.auth.signInWithPassword)).toHaveBeenCalledWith({
      email: 'test@example.com',
      password: 'password'
    });
    expect(signInResult).toEqual({ error: null });
  });

  it('should handle Google sign in with /auth redirectTo by default', async () => {
    window.sessionStorage.getItem = vi.fn().mockReturnValue(null);

    const { result } = renderAuthHook();

    // Wait for initial load
    await flushAuthTimers();

    expect(result.current?.isLoading).toBe(false);

    let signInResult;
    await act(async () => {
      signInResult = await result.current!.signInWithGoogle();
    });

    expect(vi.mocked(supabase.auth.signInWithOAuth)).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: 'http://localhost:3000/auth',
      },
    });
    expect(signInResult).toEqual({ error: null });
  });

  it('stores a pending organization name before Google OAuth signup', async () => {
    const setItem = vi.spyOn(sessionStorage, 'setItem');

    const { result } = renderAuthHook();
    await flushAuthTimers();

    await act(async () => {
      await result.current!.signInWithGoogle({ organizationName: '  Fleet Co  ', termsAccepted: true });
    });

    expect(setItem).toHaveBeenCalledWith(
      PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY,
      expect.any(String),
    );
    const stored = setItem.mock.calls.find(
      ([key]) => key === PENDING_SIGNUP_ORGANIZATION_STORAGE_KEY,
    )?.[1];
    expect(typeof stored).toBe('string');
    expect(JSON.parse(stored as string)).toEqual({
      name: 'Fleet Co',
      acceptedVersion: ACCEPTANCE_VERSION,
      startedAt: expect.any(Number),
    });
    setItem.mockRestore();
  });

  it('should pass pendingRedirect as next on Google OAuth redirectTo', async () => {
    const pending = '/qr/equipment/abc-123?qr=true';
    window.sessionStorage.getItem = vi.fn().mockReturnValue(pending);

    const { result } = renderAuthHook();
    await flushAuthTimers();

    await act(async () => {
      await result.current!.signInWithGoogle();
    });

    expect(window.sessionStorage.getItem).toHaveBeenCalledWith('pendingRedirect');
    expect(vi.mocked(supabase.auth.signInWithOAuth)).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: `http://localhost:3000/auth?next=${encodeURIComponent(pending)}`,
      },
    });
  });

  it('should ignore unsafe pendingRedirect when building Google OAuth redirectTo', async () => {
    window.sessionStorage.getItem = vi.fn().mockReturnValue('https://evil.com');

    const { result } = renderAuthHook();
    await flushAuthTimers();

    await act(async () => {
      await result.current!.signInWithGoogle();
    });

    expect(vi.mocked(supabase.auth.signInWithOAuth)).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: 'http://localhost:3000/auth',
      },
    });
  });

  it('should handle sign out', async () => {
    vi.mocked(supabase.auth.signOut).mockResolvedValue({ error: null });

    const { result } = renderAuthHook();

    // Set up initial state with user
    act(() => {
      authStateChangeCallback('SIGNED_IN', mockSession);
    });

    await act(async () => {
      await result.current!.signOut();
    });

    expect(vi.mocked(supabase.auth.signOut)).toHaveBeenCalled();
    expect(window.sessionStorage.removeItem).toHaveBeenCalledWith('pendingRedirect');
    expect(result.current?.user).toBe(null);
    expect(result.current?.session).toBe(null);
  });

  it('should handle sign out errors gracefully', async () => {
    const mockError = {
      message: 'Network error',
      code: 'network_error',
      status: 500,
    } as AuthError;
    vi.mocked(supabase.auth.signOut).mockResolvedValue({ error: mockError });
    console.warn = vi.fn();

    const { result } = renderAuthHook();

    await act(async () => {
      await result.current!.signOut();
    });

    expect(console.warn).toHaveBeenCalledWith('⚠️ Server-side logout failed', mockError);
    expect(result.current?.user).toBe(null);
    expect(result.current?.session).toBe(null);
  });

  it('should clean up subscription on unmount', () => {
    const { unmount } = renderAuthHook();

    unmount();

    expect(mockSubscription.unsubscribe).toHaveBeenCalled();
  });
});