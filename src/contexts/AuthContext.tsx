
import React, { createContext, useState, useEffect } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { logger } from '@/utils/logger';
import {
  buildGoogleOAuthRedirectTo,
  clearPendingRedirect,
  getPendingRedirect,
  getSafeNextParam,
} from '@/utils/redirectValidation';
import { schedulePendingTermsAcceptanceFlush } from '@/lib/termsAcceptanceRecording';
import { activateOfflineAccount } from '@/lib/offlineAccount';
import { hasOfflineKey } from '@/lib/offlineKeys';
import { syncRecoverySession } from '@/lib/recoverySession';
import { readStoredAuthSession } from '@/lib/offlineSession';
import { setActivePersistenceUser } from '@/lib/queryPersistence';
import {
  applyPendingSignupOrganizationName,
  clearPendingSignupOrganizationName,
  setPendingSignupOrganizationName,
  takeGoogleSignupAcceptance,
  isFirstGoogleSignIn,
} from '@/services/pendingSignupOrganization';

/**
 * Throttle duration for applying pending admin grants.
 * 1 hour = 60 minutes * 60 seconds * 1000 milliseconds
 */
const ADMIN_GRANTS_THROTTLE_MS = 60 * 60 * 1000;

interface AuthContextType {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  recoveringPassword?: boolean;
  reviewGoogleTerms?: boolean;
  finishGoogleTermsReview?: (userId: string) => void;
  signUp: (email: string, password: string, name: string, captchaToken?: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string, captchaToken?: string) => Promise<{ error: Error | null }>;
  signInWithGoogle: (options?: { organizationName?: string; termsAccepted?: boolean }) => Promise<{ error: Error | null }>;
  signOut: (options?: { scope: 'local' }) => Promise<void>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const AuthContext = createContext<AuthContextType | undefined>(undefined);


export const AuthProvider: React.FC<{ children: React.ReactNode; preserveAuthForm?: boolean }> = ({
  children, preserveAuthForm = false,
}) => {
  const [recoveryUserId, setRecoveryUserId] = useState<string | null>(null);
  const [googleReviewId, setGoogleReviewId] = useState<string | null>(null);
  const [reviewedId, setReviewedId] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [storage, setStorage] = useState<{ id: string; failed: boolean } | null>(null);
  const userId = user?.id ?? null;

  useEffect(() => {
    if (isLoading) return;
    let current = true;
    setActivePersistenceUser(null);
    const ready = (failed: boolean) => {
      if (!current) return;
      setStorage(userId ? { id: userId, failed } : null);
      if (!failed) setActivePersistenceUser(userId);
    };
    void activateOfflineAccount(userId).then(() => ready(false), () => ready(true));
    return () => { current = false; };
  }, [userId, isLoading]);

  useEffect(() => {
    logger.debug('AuthProvider - Setting up auth listener');

    // Failsafe if INITIAL_SESSION never arrives (storage/init failure).
    // Keep this after the listener so a normal bootstrap clears it first.
    const bootstrapTimeoutMs = 8_000;
    let receivedAuthEvent = false;

    // Keep a signed-in user signed in when the Auth server cannot be reached.
    // Once the one-hour token has expired the SDK retries the refresh for up
    // to 30 seconds before it reports anything, so waiting for it would leave
    // an offline technician on a spinner and then on the sign-in page.
    const fallBackToStoredSession = () => {
      if (receivedAuthEvent) return;
      const storedSession = readStoredAuthSession();
      if (!storedSession) return;
      setSession(storedSession);
      setUser(storedSession.user);
      setIsLoading(false);
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      fallBackToStoredSession();
    }

    const bootstrapTimeoutId = window.setTimeout(() => {
      // Online but the Auth server is not answering (weak signal).
      fallBackToStoredSession();
      setIsLoading((stillLoading) => {
        if (stillLoading) {
          logger.warn('Auth bootstrap timeout — clearing loading without INITIAL_SESSION');
        }
        return false;
      });
    }, bootstrapTimeoutMs);
    
    // Set up auth state listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (import.meta.env.DEV) {
          logger.debug('Auth state change', {
            event,
            user: session?.user?.email || 'none',
            timestamp: new Date().toISOString()
          });
        }
        
        receivedAuthEvent = true;

        // Distinguish between different types of auth events
        const isTokenRefresh = event === 'TOKEN_REFRESHED';
        const isSignIn = event === 'SIGNED_IN';
        
        // With no connection the SDK cannot refresh an expired token, so it
        // reports no session at startup even though the user is still signed
        // in. It only keeps the stored session when the refresh failed for
        // connectivity reasons (a rejected session is removed), so use that
        // one to keep the app open offline. The SDK swaps in a fresh session
        // (TOKEN_REFRESHED) or signs out for real once it is back online.
        const activeSession =
          session ?? (event === 'INITIAL_SESSION' ? readStoredAuthSession() : null);

        if (event === 'PASSWORD_RECOVERY' || event === 'INITIAL_SESSION' ||
            event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
          setRecoveryUserId(syncRecoverySession(event, session));
        }
        if (event === 'SIGNED_OUT') {
          setGoogleReviewId(null);
          setReviewedId(null);
        }
        setSession(activeSession);
        setUser(activeSession?.user ?? null);
        setIsLoading(false);
        window.clearTimeout(bootstrapTimeoutId);

        if (
          session?.user &&
          (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')
        ) {
          const accepted = takeGoogleSignupAcceptance(session.user);
          // Recheck the recorded agreement on Google callbacks, including a
          // later login after someone left the original signup unfinished.
          if (accepted) setReviewedId(session.user.id);
          if (session.user.app_metadata?.provider === 'google' &&
              (window.location.pathname === '/auth' || isFirstGoogleSignIn(session.user))) {
            setGoogleReviewId(session.user.id);
          }
          schedulePendingTermsAcceptanceFlush(session.user, accepted);
          void applyPendingSignupOrganizationName(session.user);
        }

        // Auth and SmartLanding own navigation after session and MFA resolution.
        if (isSignIn && session?.user) {
          // Apply pending admin grants for Google-verified users.
          // Note: The handle_new_user trigger also calls this for NEW users, but this
          // client-side call is needed for EXISTING users who may have pending grants
          // that were created after their initial sign-up. The RPC is idempotent.
          // 
          // We use localStorage (not sessionStorage) for cross-window/tab persistence:
          // - localStorage persists across browser windows and restarts
          // - Timestamp check (1 hour) prevents excessive calls while ensuring grants
          //   are eventually applied for users who haven't logged in recently
          // The RPC is lightweight and idempotent, so occasional duplicate calls are acceptable.
          // Note: The cache key only includes user_id (not organization_id) because
          // apply_pending_admin_grants_for_user applies grants for the user across ALL
          // organizations they belong to, so organization context isn't needed.
          const adminGrantsCacheKey = `equipqr_admin_grants_${session.user.id}`;
          // Throttle key is strictly necessary (RPC rate limiting), not a UI preference.
          let lastAppliedAt = 0;
          try {
            lastAppliedAt = Number(localStorage.getItem(adminGrantsCacheKey)) || 0;
          } catch {
            // Storage is optional. The grant RPC is idempotent.
          }
          const shouldApplyGrants = Date.now() - lastAppliedAt > ADMIN_GRANTS_THROTTLE_MS;

          if (shouldApplyGrants) {
            // Defer the RPC until the supabase-js client has had a chance to
            // attach the new session's JWT to its internal fetch wrapper.
            // Calling immediately can race the auth state update and produce
            // a request whose Authorization header still reflects the
            // previous (or empty) session, causing the SQL self-only guard
            // to mismatch and surface as an HTTP 400. We:
            //   1) await getSession() to confirm the JWT is attached and
            //      that its user matches the event payload, then
            //   2) queueMicrotask the RPC so it dispatches on the next tick.
            const userIdAtSignIn = session.user.id;
            queueMicrotask(() => {
              supabase.auth.getSession()
                .then(({ data: { session: liveSession } }) => {
                  if (!liveSession?.access_token || liveSession.user?.id !== userIdAtSignIn) {
                    // Session is not yet (or no longer) consistent with the
                    // SIGNED_IN payload. Skip silently — the next sign-in or
                    // cache miss will retry. Avoid noisy console output.
                    return;
                  }

                  // Promise.resolve() lifts the Supabase PromiseLike into a real
                  // Promise so .catch() also covers errors thrown in .then().
                  Promise.resolve(
                    supabase.rpc('apply_pending_admin_grants_for_user', {
                      p_user_id: userIdAtSignIn,
                    }),
                  )
                    .then(({ error }) => {
                      if (error) throw error;
                      localStorage.setItem(adminGrantsCacheKey, String(Date.now()));
                    })
                    .catch((error) => {
                      if (import.meta.env.DEV) {
                        logger.warn('Failed to apply pending admin grants', error);
                      }
                    });
                })
                .catch((error) => {
                  // Swallow getSession() rejections so they don't surface as
                  // unhandled promise rejections (which would defeat the
                  // console-quieting purpose of this whole code path). The
                  // next SIGNED_IN event will retry the grants application.
                  if (import.meta.env.DEV) {
                    logger.warn('Deferred getSession() failed; skipping admin grants', error);
                  }
                });
            });
          }
        }

        // Don't trigger session refresh for token refreshes - this is normal
        if (isTokenRefresh) {
          // Token refreshed - maintaining current session state
        }
      }
    );

    // Bootstrap from onAuthStateChange only — the SDK emits INITIAL_SESSION
    // after storage init. A parallel getSession() raced that callback and could
    // leave non-deterministic session / isLoading state on cold load.
    return () => {
      window.clearTimeout(bootstrapTimeoutId);
      subscription.unsubscribe();
    };
  }, []);

  const signUp = async (
    email: string,
    password: string,
    name: string,
    captchaToken?: string,
  ): Promise<{ error: Error | null }> => {
    const redirectUrl = `${window.location.origin}/`;
    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (!trimmedName) {
      return { error: new Error('Full name is required') };
    }

    const { error } = await supabase.auth.signUp({
      email: trimmedEmail,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        ...(captchaToken ? { captchaToken } : {}),
        data: {
          name: trimmedName
        }
      }
    });
    
    return { error };
  };

  const signIn = async (email: string, password: string, captchaToken?: string) => {
    clearPendingSignupOrganizationName();
    // The form owns submission progress. Global loading would unmount it on failure.
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
      ...(captchaToken ? { options: { captchaToken } } : {}),
    });

    return { error };
  };

  const signInWithGoogle = async (options?: { organizationName?: string; termsAccepted?: boolean }) => {
    const organizationName = options?.organizationName?.trim();
    if (organizationName) {
      if (!options?.termsAccepted) {
        return { error: new Error('Accept the Terms of Service and Privacy Policy to continue.') };
      }
      if (!setPendingSignupOrganizationName(organizationName, options.termsAccepted)) {
        return { error: new Error('Google signup needs browser storage. Enable it or sign up with email.') };
      }
    } else {
      clearPendingSignupOrganizationName();
    }

    const redirectTo = buildGoogleOAuthRedirectTo(
      window.location.origin,
      getSafeNextParam(window.location.search) ?? getPendingRedirect(),
    );

    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) clearPendingSignupOrganizationName();
      return { error };
    } catch (error) {
      clearPendingSignupOrganizationName();
      throw error;
    }
  };

  const signOut = async (options?: { scope: 'local' }) => {
    try {
      // Let Supabase handle all auth storage cleanup
      const { error } = await supabase.auth.signOut(options);
      
      if (error) {
        logger.warn('Server-side logout failed', error);
        if (recoveryUserId || options?.scope === 'local') throw error;
      }
    } catch (error) {
      // Let a recovery page offer Retry while the provider still has a session.
      if (recoveryUserId || options?.scope === 'local') throw error;
      logger.error('Exception during logout', error);
    }

    // A failed storage operation can leave a session that bootstrap would restore.
    // Confirm sign-out before a public flow switches accounts or closes recovery.
    if (options?.scope === 'local' || recoveryUserId) {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (data.session || readStoredAuthSession()) {
        throw new Error('The current browser session is still active.');
      }
    }

    // Clear application-specific storage
    try {
      clearPendingRedirect();
      clearPendingSignupOrganizationName();
      // Clear admin grants cache keys from localStorage (they start with equipqr_admin_grants_)
      Object.keys(localStorage)
        .filter(key => key.startsWith('equipqr_admin_grants_'))
        .forEach(key => localStorage.removeItem(key));
    } catch (storageError) {
      logger.warn('Error clearing storage', storageError);
    }

    // Reset local state
    syncRecoverySession('SIGNED_OUT', null);
    setRecoveryUserId(null);
    setUser(null);
    setSession(null);

    setActivePersistenceUser(null);
    await activateOfflineAccount(null).catch(() => logger.warn('Offline cleanup incomplete'));
  };

  return (
    <AuthContext.Provider value={{ 
      user, 
      session, 
      isLoading,
      recoveringPassword: !!userId && recoveryUserId === userId,
      reviewGoogleTerms: !!userId && googleReviewId === userId && reviewedId !== userId,
      finishGoogleTermsReview: setReviewedId,
      signUp, 
      signIn, 
      signInWithGoogle,
      signOut 
    }}>
      {!preserveAuthForm && userId && storage?.id !== userId && !hasOfflineKey(userId) ? (
        <div role="status">Opening saved changes…</div>
      ) : (
        <>
          {userId && storage?.failed && (
            <div role="alert">Offline storage unavailable. Stay connected and keep this browser’s data.</div>
          )}
          {children}
        </>
      )}
    </AuthContext.Provider>
  );
};
