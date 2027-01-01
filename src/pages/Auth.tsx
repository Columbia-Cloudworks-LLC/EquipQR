import { VideoGuideLink } from '@/components/support/VideoGuideLink';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { z } from 'zod';
import { useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { CheckCircle, ExternalLink, Loader2, Mail, QrCode } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useMFA } from '@/hooks/useMFA';
import { isMFAEnabled } from '@/lib/flags';
import {
  clearPendingRedirect,
  getPendingRedirect,
  getSafeNextParam,
  getSafeRedirectPath,
  isSafeRedirectPath,
} from '@/utils/redirectValidation';
import '@/components/landing/shop.css';
import { PageSEO } from '@/components/seo/PageSEO';
import Logo from '@/components/ui/Logo';
import GoogleAccountTerms from '@/components/auth/GoogleAccountTerms';
import SignUpForm from '@/components/auth/SignUpForm';
import SignInForm from '@/components/auth/SignInForm';
import MFAVerification from '@/components/auth/MFAVerification';
import LegalFooter from '@/components/layout/LegalFooter';
import { useAppToast } from '@/hooks/useAppToast';

type AuthMode = 'signin' | 'signup';

interface SignupSuccessState {
  message: string;
  email?: string;
}

const EMAIL_PROVIDER_INBOX_URLS: Record<string, string> = {
  'aol.com': 'https://mail.aol.com/',
  'fastmail.com': 'https://app.fastmail.com/mail/Inbox',
  'gmail.com': 'https://mail.google.com/mail/u/0/#inbox',
  'googlemail.com': 'https://mail.google.com/mail/u/0/#inbox',
  'hey.com': 'https://app.hey.com/',
  'hotmail.com': 'https://outlook.live.com/mail/0/inbox',
  'icloud.com': 'https://www.icloud.com/mail',
  'live.com': 'https://outlook.live.com/mail/0/inbox',
  'mac.com': 'https://www.icloud.com/mail',
  'me.com': 'https://www.icloud.com/mail',
  'msn.com': 'https://outlook.live.com/mail/0/inbox',
  'outlook.com': 'https://outlook.live.com/mail/0/inbox',
  'proton.me': 'https://mail.proton.me/u/0/inbox',
  'protonmail.com': 'https://mail.proton.me/u/0/inbox',
  'rocketmail.com': 'https://mail.yahoo.com/',
  'yahoo.com': 'https://mail.yahoo.com/',
  'ymail.com': 'https://mail.yahoo.com/',
  'zoho.com': 'https://mail.zoho.com/',
};

const getEmailProviderInboxUrl = (email?: string) => {
  const domain = email?.split('@')[1]?.trim().toLowerCase();
  return domain ? EMAIL_PROVIDER_INBOX_URLS[domain] : undefined;
};

/** Prefer OAuth `?next=`, then sessionStorage pendingRedirect; else fallback. */
function navigateAfterAuth(
  search: string,
  navigate: NavigateFunction,
  fallback = '/',
): void {
  const pendingRedirect = getSafeNextParam(search) ?? getPendingRedirect();
  if (pendingRedirect) {
    clearPendingRedirect();
    navigate(getSafeRedirectPath(pendingRedirect), { replace: true });
    return;
  }
  navigate(fallback, { replace: true });
}

const invitationState = z.object({
  invitation: z.object({
    email: z.string(),
    orgId: z.string(),
    orgName: z.string(),
    reopen: z.boolean(),
  }),
});

const Auth = () => {
  const navigate = useNavigate();
  const { user, signOut, signInWithGoogle, isLoading: authLoading, reviewGoogleTerms, finishGoogleTermsReview } = useAuth();
  const reviewTerms = reviewGoogleTerms && user && finishGoogleTermsReview;
  const { needsVerification, refreshMFAStatus } = useMFA();
  const location = useLocation();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<SignupSuccessState | null>(null);
  const [pendingQRScan, setPendingQRScan] = useState<string | null>(null);
  const [showMFAVerification, setShowMFAVerification] = useState(false);
  const [awaitingAgreement, setAwaitingAgreement] = useState(false);
  const suppressAuthRedirectRef = useRef(false);
  const { success: showSuccessToast } = useAppToast();

  const { parsedMode, prefillEmail, invitedOrgId, invitedOrgName, reopenInvitation } = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const invitation = invitationState.safeParse(location.state).data?.invitation;
    // InvitationAccept supplies this state only after looking up a pending token.
    // An auth URL by itself cannot establish who invited someone.
    const modeParam = params.get('mode');
    const tabParam = params.get('tab');
    const parsed: AuthMode =
      modeParam === 'signin' || modeParam === 'signup'
        ? modeParam
        : tabParam === 'signin' || tabParam === 'signup'
          ? tabParam
          : 'signin';
    return {
      parsedMode: invitation && modeParam !== 'signin' ? 'signup' : parsed,
      prefillEmail: invitation?.email,
      reopenInvitation: invitation?.reopen,
      invitedOrgId: invitation?.orgId,
      invitedOrgName: invitation?.orgName,
    };
  }, [location.search, location.state]);

  const [mode, setMode] = useState<AuthMode>(parsedMode);

  useEffect(() => {
    setMode(parsedMode);
  }, [parsedMode]);

  // Detect QR-scan messaging from OAuth `?next=` or existing sessionStorage.
  // Do not copy `next` into sessionStorage — keep the destination in the URL
  // (and any pre-OAuth pendingRedirect already stored by QR/ProtectedRoute).
  // Always recompute so query-only navigations clear a stale QR prompt.
  useEffect(() => {
    const pendingRedirect =
      getSafeNextParam(location.search) ?? getPendingRedirect();
    const isQrDestination =
      !!pendingRedirect &&
      isSafeRedirectPath(pendingRedirect) &&
      (pendingRedirect.includes('qr=true') || pendingRedirect.startsWith('/qr/'));
    setPendingQRScan(!isQrDestination ? null
      : pendingRedirect.startsWith('/qr/inventory/') ? 'inventory item'
      : pendingRedirect.startsWith('/qr/work-order/') ? 'work order' : 'equipment');
  }, [location.search]);

  // A sign-out in another tab also invalidates the current MFA challenge.
  useEffect(() => {
    if (!user && !authLoading) setShowMFAVerification(false);
  }, [user, authLoading]);

  // Handle pending redirects after authentication in one effect
  // (avoids race conditions from a second redirect hook).
  useEffect(() => {
    if (user && !authLoading && !isLoading) {
      // Keep the post-signup success view visible until the user continues to sign-in.
      if (suppressAuthRedirectRef.current || success) return;

      // If MFA is enabled and user needs verification (e.g., after Google OAuth),
      // show the MFA verification screen instead of redirecting
      if (isMFAEnabled() && needsVerification && !showMFAVerification) {
        setShowMFAVerification(true);
        return;
      }

      // Don't redirect if we're showing MFA verification
      if (showMFAVerification || reviewTerms) return;

      navigateAfterAuth(location.search, navigate);
    }
  }, [
    user,
    authLoading,
    isLoading,
    navigate,
    needsVerification,
    showMFAVerification,
    reviewTerms,
    success,
    location.search,
  ]);

  const handleSuccess = (message: string, email?: string) => {
    setAwaitingAgreement(false);
    setError(null);
    if (email) {
      suppressAuthRedirectRef.current = true;
      setSuccess({ message, email });
      showSuccessToast({
        title: 'Check your email',
        description: message,
        duration: 10000,
      });
      return;
    }

    suppressAuthRedirectRef.current = false;
    setSuccess(null);
    showSuccessToast({
      title: 'Success',
      description: message,
      duration: 10000,
    });
  };

  const changeMode = (nextMode: AuthMode) => {
    const params = new URLSearchParams(location.search);
    params.delete('tab');
    params.set('mode', nextMode);
    setError(null);
    setMode(nextMode);
    navigate(`/auth?${params}`, { replace: true, state: location.state });
  };

  const handleReturnToSignIn = async () => {
    // Never route an active signup session around a failed agreement retry.
    if (awaitingAgreement && user) {
      setIsLoading(true);
      try {
        await signOut({ scope: 'local' });
      } catch {
        setError('Could not sign out. Retry saving your agreement or check your connection.');
        return;
      } finally {
        setIsLoading(false);
      }
    }
    setAwaitingAgreement(false);
    suppressAuthRedirectRef.current = false;
    setSuccess(null);
    changeMode('signin');
  };

  const handleError = (errorMessage: string, awaitingAcceptance = false) => {
    setAwaitingAgreement(awaitingAcceptance);
    suppressAuthRedirectRef.current = awaitingAcceptance;
    setError(errorMessage);
    setSuccess(null);
  };

  const handleGoogleSignIn = async (organizationName?: string) => {
    setIsLoading(true);
    setError(null);

    try {
      const { error } = await signInWithGoogle(
        organizationName ? { organizationName, termsAccepted: true } : undefined,
      );
      if (error) handleError(error.message);
    } catch {
      handleError('Unable to reach Google. Check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // Called by SignInForm when MFA is required after password auth
  const handleMFARequired = useCallback(() => {
    setShowMFAVerification(true);
    setError(null);
  }, []);

  // Called when MFA verification succeeds
  const handleMFASuccess = useCallback(async () => {
    // Refresh MFA status BEFORE clearing the flag so the redirect effect
    // sees needsVerification === false and won't re-show the MFA screen.
    await refreshMFAStatus();
    setShowMFAVerification(false);
  }, [refreshMFAStatus]);

  const joining = Boolean(invitedOrgId || invitedOrgName);
  const inboxUrl = getEmailProviderInboxUrl(success?.email);

  if (authLoading) {
    return (
      <main id="main-content" tabIndex={-1} data-route-loading className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" aria-hidden />
        <p className="sr-only" role="status">Checking your session…</p>
      </main>
    );
  }

  return (
    <div className="shop-auth min-h-screen flex flex-col">
      <PageSEO title={mode === 'signup' ? 'Create an account' : 'Sign in'} noindex />
      <main id="main-content" tabIndex={-1} className="flex-1 flex flex-col items-center justify-center p-3 sm:p-6">
        <a href="/" className="shop-brand mb-6" aria-label="EquipQR home">
          <Logo size="md" title="" /> EquipQR
        </a>
        <Card className="w-full max-w-md [overflow-wrap:anywhere]">
          <CardHeader className="text-center px-6 pt-6 pb-4 sm:px-7 sm:pt-7 sm:pb-5">
            <CardTitle as="h1" data-route-heading="true" tabIndex={-1} className="text-2xl">
              {reviewTerms && !showMFAVerification ? 'Review your account' : pendingQRScan && mode === 'signin'
                ? 'Sign in to continue'
                : mode === 'signup'
                  ? joining ? 'Join your organization' : 'Create your organization'
                  : 'Sign in to EquipQR'}
            </CardTitle>
            <CardDescription>
              {reviewTerms && !showMFAVerification ? user?.email : pendingQRScan && mode === 'signin' ? (
                <span className="flex items-center justify-center gap-2 text-info">
                  <QrCode className="h-4 w-4" />
                  <span>Complete sign in to view scanned {pendingQRScan}</span>
                </span>
              ) : mode === 'signup' ? (
                joining ? 'Use the email address that received the invitation.' : 'Set up your shop and invite your crew.'
              ) : (
                'Open your equipment records and work orders.'
              )}
            </CardDescription>
            {joining ? (
              <VideoGuideLink article="account/accept-an-invitation">Watch how to join a shop</VideoGuideLink>
            ) : mode === 'signup' && !reviewTerms && !showMFAVerification ? (
              <VideoGuideLink article="get-started/create-account-and-organization">Watch how to set up your shop</VideoGuideLink>
            ) : null}
            {reopenInvitation && <p role="status">Browser storage is unavailable. Open the original invitation again after signing in.</p>}
          </CardHeader>
          <CardContent className="px-6 pb-8 sm:px-7 sm:pb-8">
            {success ? (
              <div data-testid="signup-success-page" className="space-y-5 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success/15">
                  <CheckCircle className="h-7 w-7 text-success" aria-hidden />
                </div>
                <div className="space-y-2">
                  <h2 className="text-xl font-semibold">Check your email</h2>
                  <p className="text-sm text-muted-foreground">
                    {success.email ? (
                      <>
                        We sent a verification link to <span className="font-medium text-foreground">{success.email}</span>.
                      </>
                    ) : (
                      'We sent you a verification link.'
                    )}{' '}
                    {joining
                      ? 'Verify your email, sign in and select Accept Invitation. If the invitation does not appear, reopen the original link.'
                      : 'Open your inbox, verify your account, then return to sign in.'}
                  </p>
                </div>
                <Alert className="border-success/40 bg-success/10 text-left text-foreground">
                  <Mail className="h-4 w-4 text-success" />
                  <AlertTitle>Signup was accepted</AlertTitle>
                  <AlertDescription>{success.message}</AlertDescription>
                </Alert>
                <div className="space-y-2">
                  {inboxUrl ? (
                    <Button asChild className="w-full">
                      <a href={inboxUrl} target="_blank" rel="noopener noreferrer">
                        Open email inbox
                        <ExternalLink className="h-4 w-4" aria-hidden />
                      </a>
                    </Button>
                  ) : null}
                  <Button type="button" variant={inboxUrl ? 'outline' : 'default'} className="w-full" onClick={handleReturnToSignIn}>
                    I verified my email - sign in
                  </Button>
                </div>
              </div>
            ) : showMFAVerification ? (
              <MFAVerification onSuccess={handleMFASuccess} />
            ) : reviewTerms && user ? (
              <GoogleAccountTerms key={user.id} userId={user.id} onReviewed={finishGoogleTermsReview} />
            ) : (
            <div className="w-full">
              {mode === 'signin' ? (
                <SignInForm
                  onError={handleError}
                  isLoading={isLoading}
                  setIsLoading={setIsLoading}
                  onGoogleSignIn={() => {
                    void handleGoogleSignIn();
                  }}
                  onMFARequired={handleMFARequired}
                />
              ) : (
                <SignUpForm
                  onBeforeSignupSubmit={() => {
                    suppressAuthRedirectRef.current = true;
                  }}
                  onSuccess={handleSuccess}
                  onError={handleError}
                  onGoogleSignUp={(organizationName) => {
                    void handleGoogleSignIn(organizationName);
                  }}
                  isLoading={isLoading}
                  setIsLoading={setIsLoading}
                  prefillEmail={prefillEmail}
                  invitedOrgId={invitedOrgId}
                  invitedOrgName={invitedOrgName}
                />
              )}

              <p className="mt-6 text-center text-sm text-muted-foreground">
                {mode === 'signin' ? (
                  <>
                    New to EquipQR?{' '}
                    <button
                      type="button"
                      className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                      disabled={isLoading}
                      onClick={() => changeMode('signup')}
                    >
                      Create an account
                    </button>
                  </>
                ) : (
                  <>
                    {!awaitingAgreement && 'Already have an account? '}
                    <button
                      type="button"
                      className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                      disabled={isLoading}
                      onClick={handleReturnToSignIn}
                    >
                      {awaitingAgreement && user ? 'Sign out of this device' : 'Sign in'}
                    </button>
                  </>
                )}
              </p>
            </div>
            )}
            
            {error && !showMFAVerification ? (
              <Alert className="mt-4" variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
          </CardContent>
        </Card>
        <a href="/support" className="mt-4 inline-flex min-h-11 items-center text-sm underline underline-offset-4">Contact support</a>
      </main>
      <LegalFooter contextAware={false} />
    </div>
  );
};

export default Auth;

