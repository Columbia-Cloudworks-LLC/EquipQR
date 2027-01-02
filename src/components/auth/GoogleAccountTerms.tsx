import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { recordTermsAcceptance, userHasCurrentTermsAcceptanceRow } from '@/lib/termsAcceptanceRecording';
import SignUpTermsAcceptance from './SignUpTermsAcceptance';

// Google can create an account even when the visitor used the login button.
export default function GoogleAccountTerms({ userId, onReviewed }: {
  userId: string;
  onReviewed: (id: string) => void;
}) {
  const { session, signOut } = useAuth();
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(true);
  const [action, setAction] = useState<'save' | 'signout' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signingOut = action === 'signout';
  useEffect(() => {
    if (signingOut) return;
    let active = true;
    void userHasCurrentTermsAcceptanceRow(userId).catch(() => false).then(recorded => {
      if (!active) return;
      if (recorded) onReviewed(userId);
      else setChecking(false);
    });
    return () => { active = false; };
  }, [userId, onReviewed, signingOut]);

  async function leaveReview() {
    if (action) return;
    setAction('signout');
    setError(null);
    try {
      await signOut({ scope: 'local' });
    } catch {
      setError('Could not confirm sign-out. Try again before leaving this device.');
      setAction(null);
    }
  }

  async function confirm() {
    if (!checked || checking || action || session?.user.id !== userId) return;
    setAction('save');
    setError(null);
    if (await recordTermsAcceptance(session.access_token)) {
      onReviewed(userId);
    } else {
      setError('Could not save your agreement. Check your connection and try again.');
      setAction(null);
    }
  }

  return (
    <div className="space-y-4">
      {checking || action ? <p role="status">{action === 'signout' ? 'Signing out…' : action === 'save' ? 'Saving agreement…' : 'Checking agreement…'}</p> : (
        <>
          <SignUpTermsAcceptance termsAccepted={checked} error={null} onCheckedChange={setChecked} />
          <Button className="w-full" disabled={!checked} onClick={confirm}>Continue</Button>
        </>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button className="w-full" variant="outline" disabled={!!action} onClick={leaveReview}>Sign out</Button>
    </div>
  );
}
