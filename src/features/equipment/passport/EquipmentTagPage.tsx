import { VideoGuideLink } from '@/components/support/VideoGuideLink';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, LockKeyhole, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import EquipQRIcon from '@/components/ui/EquipQRIcon';
import { savePendingRedirect } from '@/utils/redirectValidation';
import { useAuth } from '@/hooks/useAuth';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { useSession } from '@/hooks/useSession';
import { persistDashboardOrganizationSelection } from '@/utils/organizationSelection';
import QrPageLoadingShell from '../components/qr/QrPageLoadingShell';
import EquipmentQRScan from '../pages/EquipmentQRScan';
import { claimTag, requestAccess, resolveTag, type Resolution } from './servicePassport';
import { PassportHistory } from './PassportHistory';

function signIn(path: string) {
  savePendingRedirect(path);
  window.location.assign('/auth?tab=signin&next=' + encodeURIComponent(path));
}

function RequestAccess({ tag }: { tag: string }) {
  const [role, setRole] = useState<'viewer' | 'requestor'>('viewer');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  if (state === 'sent') return <p role="status">Request sent. A shop administrator will review your access. Scan again after approval.</p>;
  return (
    <div className="space-y-4">
      <fieldset className="space-y-2 text-sm">
        <legend className="mb-2 font-semibold">What do you need to do?</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="access" disabled={state === 'sending'} checked={role === 'viewer'} onChange={() => setRole('viewer')} />
          View service records
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="access" disabled={state === 'sending'} checked={role === 'requestor'} onChange={() => setRole('requestor')} />
          View records and request service
        </label>
      </fieldset>
      <p className="text-sm text-muted-foreground">The shop will receive your verified email and this tag. Approval adds you to the assigned team and gives you access to its machines.</p>
      <Button disabled={state === 'sending'} className="w-full" onClick={async () => {
        setState('sending');
        try {
          await requestAccess(tag, role);
          setState('sent');
        } catch {
          setState('error');
        }
      }}>Request access</Button>
      {state === 'error' && <p role="alert">Check that your email is verified and try again.</p>}
    </div>
  );
}

function ClaimForm({ tag, proof, ending }: { tag: string; proof: string; ending: string }) {
  const { sessionData } = useSession();
  const admins = (sessionData?.organizations ?? []).filter(org =>
    org.userStatus === 'active' && !org.isSupportAccess && (org.userRole === 'owner' || org.userRole === 'admin'));
  const [selected, setSelected] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const org = admins.find(item => item.id === selected);
  if (!admins.length) return <p>An owner or administrator of the next servicing organization can claim this tag.</p>;

  return (
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault();
      if (!accepted || !org || saving) return;
      setSaving(true);
      try {
        const id = await claimTag(tag, org.id, proof, accepted);
        persistDashboardOrganizationSelection(org.id);
        window.location.assign('/dashboard/equipment/' + id);
      } catch {
        setSaving(false);
        setFailed(true);
      }
    }}>
      <label className="block text-sm font-medium">New servicing organization
        <select className="mt-1 block w-full rounded-md border bg-background p-3" required value={selected}
          onChange={event => { setSelected(event.target.value); setAccepted(false); }}>
          <option value="">Choose an organization</option>
          {admins.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {org && (
        <label className="flex items-start gap-3 rounded-md border p-3 text-sm leading-relaxed">
          <input className="mt-1 h-4 w-4 shrink-0" type="checkbox" checked={accepted} required
            onChange={event => setAccepted(event.target.checked)} />
          <span>I confirm that {org.name} now services the machine with serial ending in {ending}.
            We take responsibility for this QR tag and all future service records. Prior history stays read-only.
            Our new records remain private until we release the tag.</span>
        </label>
      )}
      {failed && <p role="alert">This tag may already be claimed, or verification expired. Check the organization and scan again.</p>}
      <Button className="w-full" type="submit" disabled={!org || !accepted || saving}>
        {saving ? 'Claiming…' : 'Claim tag and continue history'}
      </Button>
    </form>
  );
}

function TagLookup({ tag, signedIn, history }: { tag: string; signedIn: boolean; history: boolean }) {
  const [result, setResult] = useState<Resolution | null>(null);
  const [suffix, setSuffix] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [networkUnavailable, setNetworkUnavailable] = useState(false);
  const [params] = useSearchParams();
  const path = '/qr/equipment/' + encodeURIComponent(tag) +
    (history ? '?history=1' : params.get('source') === 'upload' ? '?source=upload' : '');

  useEffect(() => {
    let active = true;
    resolveTag(tag, history).then(data => {
      if (active) setResult(data);
    }).catch((error: unknown) => {
      if (!active) return;
      const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
      setNetworkUnavailable(/failed to fetch|load failed|networkerror|network request failed/i.test(message));
      setFailed(true);
    });
    return () => { active = false; };
  }, [tag, history]);

  if (networkUnavailable && signedIn && !history) return <EquipmentQRScan />;
  if (!result && !failed) return <QrPageLoadingShell />;
  if (result?.state === 'tracked' && signedIn) {
    return <EquipmentQRScan resolved={result} />;
  }

  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen bg-muted/40 px-4 py-8 text-foreground sm:py-14">
      <div className={result?.state === 'verified' ? 'mx-auto max-w-2xl' : 'mx-auto max-w-md'}>
        <div className="mb-5 flex items-center gap-2 font-semibold">
          <EquipQRIcon className="h-8 w-8" title="" />EquipQR
        </div>
        <div className="space-y-5 rounded-xl border bg-card p-5 shadow-sm sm:p-7">
          {result?.state === 'private' ? (
            <>
              <LockKeyhole className="h-6 w-6 text-muted-foreground" />
              <h1 className="text-2xl font-semibold">Private service records</h1>
              <p className="text-sm text-muted-foreground">The servicing shop manages this machine’s records. Only the assigned team and shop administrators have access.</p>
              <VideoGuideLink article="field-work/request-qr-access">Watch how to request access</VideoGuideLink>
              {signedIn ? <RequestAccess tag={tag} /> : (
                <div className="space-y-3">
                  <Button className="w-full" onClick={() => signIn(path)}>Sign in <ArrowRight className="ml-2 h-4 w-4" /></Button>
                  <Button className="w-full" variant="outline" onClick={() => signIn(path + (path.includes('?') ? '&' : '?') + 'request=1')}>
                    Request access
                  </Button>
                  <p className="text-xs text-muted-foreground">Sign in or create an account to send a request to the shop.</p>
                </div>
              )}
            </>
          ) : result?.state === 'verified' ? (
            <>
              <h1 className="flex items-center gap-2 text-2xl font-semibold">
                <ShieldCheck className="h-6 w-6 text-success" />Service passport
              </h1>
              <VideoGuideLink article="equipment/release-a-service-passport">Watch how shops release service history</VideoGuideLink>
              <PassportHistory chapters={result.chapters} />
              {result.claimable && (
                <section className="space-y-3 border-t pt-5">
                  <h2 className="text-lg font-semibold">Taking over service?</h2>
                  <p className="text-sm text-muted-foreground">Claiming transfers responsibility for the sticker. It does not transfer legal ownership of the machine.</p>
                  <VideoGuideLink article="equipment/claim-tag-and-continue-history">Watch how to claim a tag</VideoGuideLink>
                  {result.proof ? (
                    <ClaimForm tag={tag} proof={result.proof} ending={result.chapters[result.chapters.length - 1].serialEnding} />
                  ) : (
                    <Button className="w-full" onClick={() => signIn(path)}>Sign in or register to claim this tag</Button>
                  )}
                </section>
              )}
            </>
          ) : result ? (
            <form className="space-y-4" onSubmit={async event => {
              event.preventDefault();
              if (busy || suffix.length !== 4) return;
              setBusy(true);
              setFailed(false);
              try {
                setResult(await resolveTag(tag, history, suffix));
                setSuffix('');
              } catch {
                setFailed(true);
              } finally {
                setBusy(false);
              }
            }}>
              <h1 className="text-2xl font-semibold">Service passport</h1>
              <p className="text-sm text-muted-foreground">Enter the last four letters or digits on the machine’s serial plate to see released service history.</p>
              <label className="block text-sm font-medium" htmlFor="serial-end">Last 4 of serial or PIN</label>
              <Input id="serial-end" className="h-12 text-center font-mono text-xl tracking-[0.35em]"
                autoComplete="off" autoCapitalize="characters" maxLength={4} required value={suffix}
                onChange={event => setSuffix(event.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase())} />
              {result.state === 'invalid' && <p role="alert">That didn’t match. Check the serial plate and try again.</p>}
              {result.state === 'limited' && <p role="alert">Too many attempts. Wait 15 minutes before trying again.</p>}
              <Button type="submit" className="w-full" disabled={busy || suffix.length !== 4}>
                {busy ? 'Checking…' : 'View service history'}
              </Button>
            </form>
          ) : null}
          {failed && <div role="alert" className="space-y-3">
            {!result && <h1 className="text-2xl font-semibold">Equipment tag unavailable</h1>}
            <p>Could not check this tag. Connect to the internet and try again.</p>
            <Button variant="outline" onClick={() => window.location.reload()}>Retry</Button>
          </div>}
        </div>
      </div>
    </main>
  );
}

export default function EquipmentTagPage() {
  const { equipmentId: tag } = useParams<{ equipmentId: string }>();
  const [params] = useSearchParams();
  const { user, isLoading } = useAuth();
  const online = useBrowserOnline();
  const history = params.get('history') === '1';
  if (isLoading || !tag) return <QrPageLoadingShell />;
  if (!online && user && !history) return <EquipmentQRScan />;
  return <TagLookup key={[tag, user?.id, history].join('/')} tag={tag} signedIn={!!user} history={history} />;
}
