import { useEffect, useState } from 'react';
import { CheckCircle2, FileText, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { estimateToken } from './estimateToken';
import { reviewEstimate, type Estimate } from './api';
import { QuoteDetails, QuoteStatus } from './QuoteDetails';
import { money } from './pricing';

export default function ReviewEstimate() {
  const [estimate, setEstimate] = useState<Estimate | null>();
  const [decision, setDecision] = useState<'approved' | 'declined'>('approved');
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let mounted = true;
    if (!estimateToken) {
      setEstimate(null);
      return;
    }
    setFailed(false);
    reviewEstimate({ p_token: estimateToken }).then(data => {
      if (mounted) setEstimate(data);
    }).catch(() => { if (mounted) setFailed(true); });
    return () => { mounted = false; };
  }, [attempt]);

  async function decide() {
    if (!consent || name.trim().length < 2 || sending) return;
    setSending(true);
    setFailed(false);
    try {
      setEstimate(await reviewEstimate({
        p_token: estimateToken, p_decision: decision, p_signer: name.trim(), p_consent: consent,
      }));
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  }

  const approve = decision === 'approved';
  return (
    <main data-clarity-mask="true" className="min-h-screen bg-muted/40 px-3 py-6 sm:py-12 print:p-0">
      <div className="mx-auto max-w-xl space-y-4">
        <div className="flex items-center gap-2 font-semibold"><FileText className="size-5" /> EquipQR</div>
        <article className="space-y-6 rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-8 print:border-0 print:shadow-none">
          {!estimate ? (
            estimate === null ? (
              <div className="space-y-2">
                <h1 className="text-xl font-semibold">This link is no longer available</h1>
                <p className="text-sm">Open the original link or contact the shop. The estimate may have expired, been withdrawn or already received a response.</p>
              </div>
            ) : failed ? (
              <Button variant="outline" onClick={() => setAttempt(attempt + 1)}>Try loading the estimate again</Button>
            ) : <p role="status">Loading estimate…</p>
          ) : (
            <>
              <header className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-muted-foreground">Repair estimate · Revision {estimate.revision}</span>
                  <QuoteStatus estimate={estimate} />
                </div>
                <h1 className="break-words text-2xl font-semibold">{estimate.shop}</h1>
              </header>
              <QuoteDetails estimate={estimate} />
              {estimate.state === 'pending' ? (
                <form className="space-y-4 print:hidden" onSubmit={event => { event.preventDefault(); void decide(); }}>
                  <fieldset disabled={sending} className="space-y-4">
                    <legend className="text-base font-semibold">Your decision</legend>
                    <div className="grid grid-cols-2 gap-2">
                      {(['approved', 'declined'] as const).map(value => (
                        <Button key={value} type="button" variant={value === decision ? 'default' : 'outline'}
                          aria-pressed={value === decision}
                          onClick={() => { setDecision(value); setConsent(false); }}>
                          {value === 'approved' ? 'Approve' : 'Decline'}
                        </Button>
                      ))}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="signature">Type your full name to sign</Label>
                      <Input id="signature" autoComplete="name" value={name} maxLength={100} required
                        onChange={event => { setName(event.target.value); setConsent(false); }} />
                    </div>
                    <label className="flex items-start gap-3 text-sm leading-5">
                      <input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={consent} required
                        onChange={event => setConsent(event.target.checked)} />
                      <span>I can make this decision. My typed name is my electronic signature.
                        {approve ? ' I authorize the work listed above for ' + money(estimate.total) + '.' : ' I decline this work.'}</span>
                    </label>
                    <Button type="submit" className="min-h-11 w-full" disabled={!consent || name.trim().length < 2}>
                      {sending ? 'Saving…' : approve ? 'Sign and approve' : 'Sign and decline'}
                    </Button>
                  </fieldset>
                  {failed && <p role="alert" className="text-sm text-destructive">We could not confirm your response. Check your connection and try again or contact the shop.</p>}
                </form>
              ) : (
                <p role="status" className="flex items-start gap-2 text-sm"><CheckCircle2 className="size-5 shrink-0" />
                  Response saved. Print or save a copy now. This link has closed.</p>
              )}
              <Button variant="outline" className="w-full print:hidden" onClick={() => window.print()}>
                <Printer className="size-4" /> Print or save PDF
              </Button>
            </>
          )}
        </article>
      </div>
    </main>
  );
}
