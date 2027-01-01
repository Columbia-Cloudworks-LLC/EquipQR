import { VideoGuideLink } from '@/components/support/VideoGuideLink';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { PageSEO } from '@/components/seo/PageSEO';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Logo from '@/components/ui/Logo';
import TurnstileWidget from '@/components/ui/TurnstileWidget';
import { useAuth } from '@/hooks/useAuth';
import { useTurnstileToken } from '@/hooks/useTurnstileToken';
import { supabase } from '@/integrations/supabase/client';
import { checkPasswordBreachedHibp } from '@/lib/hibpPasswordCheck';
import { validatePasswordComplexity } from '@/lib/passwordPolicy';
import { isSignupEmailValid } from '@/components/auth/signUpFormModel';
import '@/components/landing/shop.css';

export default function PasswordRecovery() {
  const { user, isLoading, recoveringPassword, signOut } = useAuth();
  const { search } = useLocation();
  const navigate = useNavigate();

  async function cancelRecovery() {
    setBusy(true);
    setError('');
    try {
      await signOut(result === 'signout' ? undefined : { scope: 'local' });
      if (result === 'signout') {
        setResult('updated');
        setBusy(false);
        setError('');
      } else navigate('/auth', { replace: true });
    } catch {
      setError('Could not sign out. Check your connection and try again.');
      setBusy(false);
    }
  }
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'sent' | 'updated' | 'signout' | null>(null);
  const [error, setError] = useState('');
  const { captchaToken, setCaptchaToken, resetCaptcha, captchaAttempt } = useTurnstileToken();
  const challenge = Boolean(import.meta.env.VITE_TURNSTILE_SITEKEY);
  // A callback URL by itself is never proof of a recovery session.
  const changing = Boolean(user && recoveringPassword);
  const complexity = validatePasswordComplexity(password);
  const ready = changing ? complexity.valid && confirm === password
    : isSignupEmailValid(email.trim()) && (!challenge || !!captchaToken);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      if (changing) {
        const safety = await checkPasswordBreachedHibp(password);
        if (safety.status === 'error') {
          setError('Could not check password safety. Please try again in a few minutes.');
          return;
        }
        if (safety.breached) {
          setError('This password appeared in a data breach. Choose a different password.');
          return;
        }
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setPassword('');
        setConfirm('');
        try {
          await signOut();
          setResult('updated');
        } catch {
          setResult('signout');
        }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin + '/auth/reset-password?from=email',
          ...(captchaToken && { captchaToken }),
        });
        if (error) throw error;
        setResult('sent');
      }
    } catch {
      setError(changing
        ? 'Could not update the password. Try a different password or open a fresh link.'
        : 'Could not send a reset link. Check your connection and try again in a few minutes.');
    } finally {
      setBusy(false);
      resetCaptcha();
    }
  }

  return (
    <div className="shop-auth min-h-screen">
      <PageSEO title="Reset your password" noindex />
      <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-5 p-4">
        <Link to="/" className="shop-brand mx-auto" aria-label="EquipQR home"><Logo size="md" title="" /> EquipQR</Link>
        <section className="space-y-4 border-t-4 border-[#ffc328] bg-card p-6">
          <h1 className="text-2xl font-semibold">{result === 'signout' ? 'Sign out to finish' : result === 'updated' ? 'Password updated'
            : result === 'sent' ? 'Check your email' : changing ? 'Set a new password' : 'Reset your password'}</h1>
          {!result && !isLoading && <VideoGuideLink article="account/reset-password">Watch how to reset your password</VideoGuideLink>}
          {isLoading ? <p role="status">Checking your link…</p> : result === 'signout' ? (
            <div className="space-y-3">
              <p role="alert">Your password changed, but this session is still open. Check your connection and sign out.</p>
              <Button disabled={busy} onClick={cancelRecovery}>{busy ? 'Signing out…' : 'Retry sign out'}</Button>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </div>
          ) : result ? (
            <p role="status">{result === 'updated' ? 'Sign in with your new password.'
              : 'If there’s an account for that email, a reset link is on its way. Check your spam folder too.'}</p>
          ) : (
            <form className="space-y-4" onSubmit={submit}>
              {changing ? (
                <>
                  <div>
                    <Label htmlFor="new-password">New password</Label>
                    <Input type="password" id="new-password" autoComplete="new-password" value={password}
                      required disabled={busy} onChange={e => setPassword(e.target.value)} aria-describedby="rules" />
                    <p id="rules" className="mt-2 text-sm text-muted-foreground" aria-live="polite">
                      {complexity.valid ? 'Password meets the requirements.' : complexity.errors.join(' · ')}
                    </p>
                  </div>
                  <div>
                    <Label htmlFor="repeat-password">Confirm new password</Label>
                    <Input id="repeat-password" type="password" autoComplete="new-password" value={confirm}
                      required disabled={busy} onChange={e => setConfirm(e.target.value)} />
                    {confirm && confirm !== password && <p className="text-sm text-destructive">Passwords do not match.</p>}
                  </div>
                </>
              ) : (
                <>
                  {new URLSearchParams(search).has('from') && (
                    <p role="alert">This link is invalid or has expired. Request another one below.</p>
                  )}
                  <p>Enter the email you use for EquipQR. We’ll send a link to choose a new password.</p>
                  <div>
                    <Label htmlFor="reset-email">Email</Label>
                    <Input type="email" autoComplete="email" id="reset-email" value={email} required
                      disabled={busy} onChange={e => setEmail(e.target.value)} />
                  </div>
                  {challenge && <TurnstileWidget key={captchaAttempt} action="password_reset"
                    onSuccess={setCaptchaToken} onExpire={() => setCaptchaToken(null)} />}
                </>
              )}
              {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
              <Button type="submit" className="w-full min-h-11" disabled={busy || !ready}>
                {busy ? 'Please wait…' : changing ? 'Update password' : 'Send reset link'}
              </Button>
            </form>
          )}
          <div className="flex flex-wrap justify-between gap-3 text-sm">
            {result === 'signout' ? null : changing && !result ? (
              <button type="button" className="min-h-11 underline" disabled={busy} onClick={cancelRecovery}>
                Cancel and sign out here
              </button>
            ) : <Link to="/auth" className="inline-flex min-h-11 items-center underline">Back to sign in</Link>}
            <Link to="/support" className="inline-flex min-h-11 items-center underline">Contact support</Link>
          </div>
        </section>
      </main>
    </div>
  );
}
