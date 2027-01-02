import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, History, QrCode } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { equipment as keys } from '@/lib/queryKeys';
import type { Tables } from '@/integrations/supabase/types';
import { displayTime, localInputTime, manageTag, type TagStatus } from './servicePassport';
import { PassportHistory } from './PassportHistory';

type Props = {
  machine: Pick<Tables<'equipment'>, 'id' | 'organization_id' | 'manufacturer' | 'model' | 'serial_number'>;
  shop: string;
  admin: boolean;
  status: TagStatus;
};

function ReleaseForm({ machine, shop, status, close, cancel }: Props & { close: () => void; cancel: boolean }) {
  const client = useQueryClient();
  const [mode, setMode] = useState<'schedule' | 'release'>('schedule');
  const [since, setSince] = useState(status.since ? localInputTime(status.since) : '');
  const [due, setDue] = useState(status.due ? localInputTime(status.due) : '');
  const [approved, setApproved] = useState(false);
  const [customerApproved, setCustomerApproved] = useState(false);
  const [shareInspection, setShareInspection] = useState(!!status.inspection);
  const [showShop, setShowShop] = useState(!!status.badge);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ key: string; chapters: TagStatus['chapters'] }>();
  const forSale = status.trade === 'sold' && !cancel;
  const previewKey = JSON.stringify([machine.id, since, mode, due, shareInspection, showShop]);
  const reviewed = preview?.key === previewKey && preview.chapters.length > 0;
  const startTime = () => status.since && since === localInputTime(status.since)
    ? status.since : new Date(since).toISOString();

  async function previewRelease() {
    if (busy) return;
    if (!(Date.parse(since) <= Date.now())) {
      setError('Check when the tag was placed.');
      return;
    }
    setBusy(true);
    setError('');
    setPreview(undefined);
    setApproved(false);
    setCustomerApproved(false);
    try {
      const result = await manageTag({
        p_equipment: machine.id, p_org: machine.organization_id, p_action: 'preview',
        p_expected_due: status.due ?? undefined, p_since: startTime(), p_badge: showShop, p_inspection: shareInspection,
      });
      if (!result.chapters.length) throw Error('Missing preview');
      setPreview({ key: previewKey, chapters: result.chapters });
    } catch {
      setError('Could not preview this history. Refresh the record and check your access.');
    } finally {
      setBusy(false);
    }
  }

  const action = cancel ? 'cancel' : mode;
  const labels = {
    cancel: 'Cancel release',
    schedule: status.due ? 'Save new time' : 'Schedule release',
    release: 'Stop tracking and release now',
  };
  const validSerial = /[a-z0-9]{4}$/i.test(machine.serial_number.trim());

  return (
    <form className="space-y-4 text-sm" onSubmit={async event => {
      event.preventDefault();
      if (busy || (forSale && !reviewed)) return;
      if (!cancel && mode === 'schedule' && !(Date.parse(due) > Date.now())) {
        setError('Select a release time in the future.');
        return;
      }
      if (!cancel && !(Date.parse(since) <= Date.now())) {
        setError('Check when the tag was placed.');
        return;
      }
      setBusy(true);
      try {
        await manageTag({
          p_equipment: machine.id, p_org: machine.organization_id, p_action: action,
          p_expected_due: status.due ?? undefined, p_approved: approved,
          p_customer_approved: customerApproved, p_badge: showShop, p_inspection: shareInspection,
          p_due: action === 'schedule' ? new Date(due).toISOString() : undefined,
          p_since: cancel ? undefined : startTime(),
        });
        toast.success(cancel ? 'Release cancelled' : mode === 'release' ? 'Tag released' : 'Release scheduled');
        close();
        void client.invalidateQueries({ queryKey: keys.list(machine.organization_id) });
        void client.invalidateQueries({ queryKey: ['equipment-trade', machine.organization_id] });
        if (action === 'release') {
          void client.invalidateQueries({ queryKey: ['equipment-access', machine.organization_id] });
          for (const key of ['first-job', 'team-based-dashboard-stats', 'team-based-equipment']) {
            void client.invalidateQueries({ queryKey: [key, machine.organization_id] });
          }
        }
      } catch {
        setError(forSale
          ? 'Check the sale checklist, open work and lender clearance for this date. Refresh the record before retrying.'
          : 'Could not change the release. Refresh the record and check the schedule and your permissions.');
      } finally {
        setBusy(false);
        void client.invalidateQueries({ queryKey: ['service-tag'] });
      }
    }}>
      <DialogHeader>
        <DialogTitle>{cancel ? 'Keep tracking this machine?' : 'Release service history'}</DialogTitle>
        <DialogDescription>
          {machine.manufacturer} {machine.model} · Serial ending in {machine.serial_number.trim().slice(-4)}
        </DialogDescription>
      </DialogHeader>
      {cancel ? (
        <p>The tag will stay with {shop}. No service history will be released at the scheduled time.</p>
      ) : (
        <>
          <p>At release, the machine becomes inactive. Anyone with the tag and the last four serial characters can see completed service dates, hours, PM completion and part numbers. Notes, photos, contacts, locations and prices stay private.</p>
          {!validSerial && <p role="alert">Update the serial number so it ends in four letters or digits before releasing.</p>}
          <label className="block font-medium" htmlFor="tracked-since">Tracked since
            <Input id="tracked-since" type="datetime-local" className="mt-1" required disabled={status.claimed}
              value={since} onChange={event => setSince(event.target.value)} />
          </label>
          {!status.claimed && <p className="text-muted-foreground">Confirm when this tag was placed. The suggested start uses the first scan or the record creation date.</p>}
          <fieldset className="flex flex-wrap gap-4">
            <legend className="mb-2 font-medium">When should tracking stop?</legend>
            <label className="flex items-center gap-2"><input type="radio" name="when" checked={mode === 'schedule'}
              onChange={() => { setMode('schedule'); setApproved(false); }} />Schedule</label>
            <label className="flex items-center gap-2"><input type="radio" name="when" checked={mode === 'release'}
              onChange={() => { setMode('release'); setApproved(false); }} />Release now</label>
          </fieldset>
          {mode === 'schedule' && (
            <label className="block font-medium" htmlFor="release-time">Release time ({Intl.DateTimeFormat().resolvedOptions().timeZone})
              <Input id="release-time" type="datetime-local" className="mt-1" required value={due} onChange={event => setDue(event.target.value)} />
            </label>
          )}
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={showShop}
            onChange={event => setShowShop(event.target.checked)} />Show “Serviced by {shop}” on this chapter</label>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={shareInspection}
              onChange={event => {
                setShareInspection(event.target.checked);
                setApproved(false);
                setCustomerApproved(false);
              }} />
            Include PM inspection counts by rating, including repair and unsafe findings. Checklist text stays private.
          </label>
          {forSale && <div className="space-y-3 rounded-lg border p-3">
            <p>Review what the buyer can see. Scheduled releases include completed work through the release time.</p>
            <Button type="button" variant="outline" disabled={busy || !validSerial} onClick={() => void previewRelease()}>
              {reviewed ? 'Refresh buyer preview' : 'Preview buyer history'}
            </Button>
            {reviewed && <PassportHistory preview chapters={[...status.chapters, ...preview.chapters]} />}
          </div>}
          {status.customer && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" required
            checked={customerApproved} onChange={event => setCustomerApproved(event.target.checked)} />
            The customer authorized release of this machine’s service history.</label>}
          <label className="flex items-start gap-2 rounded-md border p-3"><input type="checkbox" required className="mt-1"
            checked={approved} onChange={event => setApproved(event.target.checked)} />
            I have permission to publish this history. I understand that after release this chapter is permanent and another servicing organization can claim the tag.</label>
        </>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={close}>Go back</Button>
        <Button type="submit" variant={action === 'release' ? 'destructive' : 'default'}
          disabled={busy || (forSale && !reviewed) || (!cancel && (!validSerial || !approved || (status.customer && !customerApproved)))}>
          {busy ? 'Saving…' : labels[action]}
        </Button>
      </div>
    </form>
  );
}

export function ReleasePanel(props: Props) {
  const { status, admin } = props;
  const [dialog, setDialog] = useState<'manage' | 'cancel' | null>(null);
  const archived = status.state === 'archived';
  const inventory = !!status.trade && status.trade !== 'sold' && !archived;
  if (!admin && !status.due && !status.chapters.length) return null;
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4" aria-label="QR tag and history">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {status.due ? <CalendarClock className="h-5 w-5 shrink-0 text-warning" /> : <QrCode className="h-5 w-5 shrink-0" />}
          <div>
            <h2 className="font-semibold">{archived ? 'QR tag released' : status.due ? 'Release scheduled for ' + displayTime(status.due) + ' (' + Intl.DateTimeFormat().resolvedOptions().timeZone + ')' : 'Service passport'}</h2>
            <p className="text-sm text-muted-foreground">{archived ? 'This is your private archive. Scans follow the released tag.' :
              status.due ? 'This shop controls the tag until the scheduled time.' : 'Current service records are private to this shop.'}</p>
          </div>
        </div>
        {admin && !archived && <div className="flex flex-wrap gap-2">
          {status.due && <Button variant="ghost" size="sm" onClick={() => setDialog('cancel')}>Cancel release</Button>}
          {!inventory && <Button variant="outline" size="sm" onClick={() => setDialog('manage')}>
            {status.due ? 'Reschedule' : 'Release tag'}
          </Button>}
        </div>}
      </div>
      {admin && inventory && <p className="text-sm text-muted-foreground">
        Complete a sale in Acquisitions &amp; sales before releasing this tag. Keep tracking the machine during rentals.
      </p>}
      {status.chapters.length > 0 && <details className="space-y-3 border-t pt-3">
        <summary className="cursor-pointer font-medium"><History className="mr-2 inline h-4 w-4" />
          {archived ? 'Released service history' : 'Previous service history'} · Read only</summary>
        <PassportHistory chapters={status.chapters} />
      </details>}
      <Dialog open={dialog !== null && !archived} onOpenChange={open => { if (!open) setDialog(null); }}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto" data-clarity-mask="true">
          {dialog && <ReleaseForm key={status.due ?? "immediate"} {...props} cancel={dialog === 'cancel'} close={() => setDialog(null)} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}
