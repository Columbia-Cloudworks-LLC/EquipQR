import { useTurnstileToken } from '@/hooks/useTurnstileToken';
import TurnstileWidget from '@/components/ui/TurnstileWidget';
import React, { Suspense, lazy, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft, Loader2, Mail } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { isMFAEnabled } from '@/lib/flags';
import { AuthGoogleSignInButton } from '@/pages/AuthGoogleSignInButton';
const DEV_QUICK_LOGIN_ENABLED =
  import.meta.env.DEV || import.meta.env.VITE_PREVIEW_QUICK_LOGIN === 'true';
const DevQuickLogin = DEV_QUICK_LOGIN_ENABLED
  ? lazy(() => import('./DevQuickLogin'))
  : null;

interface SignInFormProps {
  onError: (error: string) => void;
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;
  onGoogleSignIn: () => void;
  /** Called when MFA verification is required after successful password auth */
  onMFARequired?: () => void;
}

const SignInForm: React.FC<SignInFormProps> = ({
  onError,
  isLoading,
  setIsLoading,
  onGoogleSignIn,
  onMFARequired,
}) => {
  const { signIn } = useAuth();
  const { captchaToken, setCaptchaToken, captchaAttempt, resetCaptcha } = useTurnstileToken();
  const captchaEnabled = Boolean(import.meta.env.VITE_TURNSTILE_SITEKEY);
  const [formData, setFormData] = useState({
    email: '',
    password: ''
  });
  const [errors, setErrors] = useState<{
    email?: string;
    password?: string;
    auth?: string;
  } | null>(null);
  const [emailSignInOpen, setEmailSignInOpen] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailSignInOpen) {
      return;
    }
    
    if (isLoading) return; // Prevent multiple submissions
    
    // Set loading immediately to prevent race conditions
    setIsLoading(true);

    try {
      const emailTrimmed = formData.email.trim();
      const { password } = formData;
      const emailValid = /[^\s@]+@[^\s@]+\.[^\s@]+/.test(emailTrimmed);
      const nextErrors: { email?: string; password?: string; auth?: string } = {};

      if (!emailTrimmed) {
        nextErrors.email = 'Email is required';
      } else if (!emailValid) {
        nextErrors.email = 'Enter a valid email address';
      }

      if (!password.trim()) {
        nextErrors.password = 'Password is required';
      }

      if (Object.keys(nextErrors).length > 0) {
        setErrors(nextErrors);
        return;
      }

      setErrors(null);

      if (captchaEnabled && !captchaToken) return;
      const { error } = captchaToken
        ? await signIn(emailTrimmed, password, captchaToken)
        : await signIn(emailTrimmed, password);
      
      if (error) {
        const msg =
          error.message?.trim() ||
          'Sign in failed. Check your email and password.';
        setErrors({ auth: msg });
        return;
      }

      // Check if MFA verification is needed after successful sign-in
      if (isMFAEnabled() && onMFARequired) {
        try {
          const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
          if (data && data.nextLevel === 'aal2' && data.currentLevel === 'aal1') {
            onMFARequired();
            return;
          }
        } catch {
          // If MFA check fails, proceed normally — user can still be prompted later
        }
      }
    } catch {
      const message = 'Unable to sign in. Check your connection and try again.';
      setErrors({ auth: message });
    } finally {
      resetCaptcha();
      setIsLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {DevQuickLogin && !captchaEnabled ? (
        <Suspense fallback={null}>
          <DevQuickLogin onAuthFailure={onError} />
        </Suspense>
      ) : null}
      {emailSignInOpen ? null : (
        <>
          <AuthGoogleSignInButton
            onClick={onGoogleSignIn}
            disabled={isLoading}
            label="Login with Google"
          />
          <p className="text-center text-xs text-muted-foreground">or</p>
          <Button type="button" variant="outline" className="w-full" disabled={isLoading} onClick={() => setEmailSignInOpen(true)}>
            <Mail className="mr-2 h-4 w-4" aria-hidden />
            Login with Email & Password
          </Button>
        </>
      )}
      {emailSignInOpen ? (
        <>
      <div className="space-y-2">
        <Label htmlFor="signin-email">Email</Label>
        <Input
          id="signin-email"
          readOnly={isLoading}
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCorrect="off"
          autoCapitalize="none"
          value={formData.email}
          onChange={(e) => {
            setFormData((prev) => ({ ...prev, email: e.target.value }));
            setErrors((prev) => {
              if (!prev?.email && !prev?.auth) return prev;
              return { ...prev, email: undefined, auth: undefined };
            });
          }}
          required
          aria-invalid={errors?.email ? 'true' : 'false'}
          aria-describedby={errors?.email ? 'signin-email-error' : undefined}
        />
        {errors?.email && (
          <p id="signin-email-error" className="text-sm text-destructive" aria-live="polite">{errors.email}</p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="signin-password">Password</Label>
        <Input
          id="signin-password"
          readOnly={isLoading}
          type="password"
          autoComplete="current-password"
          value={formData.password}
          onChange={(e) => {
            setFormData((prev) => ({ ...prev, password: e.target.value }));
            setErrors((prev) => {
              if (!prev?.password && !prev?.auth) return prev;
              return { ...prev, password: undefined, auth: undefined };
            });
          }}
          required
          aria-invalid={errors?.password || errors?.auth ? 'true' : 'false'}
          aria-describedby={
            errors?.password
              ? 'signin-password-error'
              : errors?.auth
                ? 'signin-auth-error'
                : undefined
          }
        />
        {errors?.password && (
          <p
            id="signin-password-error"
            className="text-sm text-destructive"
            aria-live="polite"
          >
            {errors.password}
          </p>
        )}
        {errors?.auth && (
          <p
            id="signin-auth-error"
            className="text-sm text-destructive"
            aria-live="polite"
          >
            {errors.auth}
          </p>
        )}
      </div>
      <div inert={isLoading} className="inert:opacity-60">
        <a href="/auth/reset-password" className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">
          Forgot your password?
        </a>
      </div>
      {captchaEnabled && (
        <TurnstileWidget
          key={captchaAttempt}
          action="login"
          onSuccess={setCaptchaToken}
          onExpire={() => setCaptchaToken(null)}
        />
      )}
      <Button type="submit" className="w-full" disabled={isLoading || (captchaEnabled && !captchaToken)}>
        {isLoading && (
          <div role="status" aria-label="Loading">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          </div>
        )}
        Sign In
      </Button>
      <button
        type="button"
        disabled={isLoading}
        className="flex min-h-11 w-full items-center justify-center gap-2 text-sm font-medium text-foreground underline underline-offset-4 hover:text-primary disabled:opacity-60"
        onClick={() => { resetCaptcha(); setEmailSignInOpen(false); }}
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        Back to Google login
      </button>
        </>
      ) : null}
    </form>
  );
};

export default SignInForm;
