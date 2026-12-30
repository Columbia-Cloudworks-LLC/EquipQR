import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, FolderLock } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { change, detail, keys, originalBlob, upload } from '@/features/private-evidence/api';
import { InlineDocument } from '@/features/private-evidence/InlineDocument';
import { pathFor } from '@/features/private-evidence/model';
import type { Edit, Proof, Rental, Requirement, Sheets } from './model';
import { control, panel } from './Forms';

function ImagePreview({ blob, label }: { blob: Blob; label: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return src ? <img className="max-h-[50vh] w-full rounded-md bg-muted object-contain" src={src} alt={label} /> : null;
}

function Original({ org, proof, label }: { org: string; proof: Proof; label: string }) {
  const [blob, setBlob] = useState<Blob>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  async function load() {
    setLoading(true);
    try { setBlob(await originalBlob(org, proof.document, proof)); }
    catch { setFailed(true); }
    finally { setLoading(false); }
  }
  return blob ? <ImagePreview blob={blob} label={label} /> :
    <Button variant="outline" size="sm" type="button" disabled={loading} onClick={() => void load()}>
      {failed ? 'Retry photo' : loading ? 'Loading…' : 'View photo'}
    </Button>;
}

function Capture({ org, file, row, choose }: {
  org: string; file: Rental; row: Requirement; choose: (proof: Proof) => void;
}) {
  const cache = useQueryClient();
  const [photo, setPhoto] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function verify() {
    if (!photo || busy) return;
    setBusy(true);
    try {
      const doc = await change(org, 'create', { subject: 'rental', subjectId: file.id, kind: 'rental_photo',
        title: (row.label + ' · ' + file.machine.name).slice(0, 120), purpose: row.label });
      const versionId = await upload(org, doc.id, doc.revision, photo, {});
      const current = await detail(org, doc.id);
      const reviewed = await change(org, 'verify', { id: doc.id, revision: current.revision, versionId,
        note: 'Checked machine and inspection view · ' + row.label });
      const v = reviewed.versions.find(item => item.id === versionId && item.decision === 'verify');
      if (!v) throw new Error('Verification unconfirmed.');
      choose({ id: v.id, document: doc.id, title: doc.title, version: v.version, bytes: v.bytes,
        contentType: v.contentType, expires: null, review: null, valid: true, pinned: false });
      setPhoto(undefined);
    } catch { setError('Could not confirm this photo. Check private documents for a partial upload before retrying.'); }
    finally {
      setBusy(false);
      void cache.invalidateQueries({ queryKey: keys(org) });
    }
  }
  return <>
    <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-3 py-2 text-xs font-medium hover:bg-muted focus-within:ring-2">
      <Camera className="size-4" />Add photo
      <input className="sr-only" type="file" aria-label={'Add photo · ' + row.label} accept="image/png,image/jpeg" onChange={event => {
        const input = event.currentTarget;
        const image = input.files?.[0];
        input.value = '';
        if (!image) return;
        if (!['image/png', 'image/jpeg'].includes(image.type) || !image.size || image.size > 10 * 1024 * 1024) {
          setError('Choose a JPEG or PNG up to 10 MB.');
          return;
        }
        setError('');
        setPhoto(image);
      }} />
    </label>
    {!photo && error && <p role="alert">{error}</p>}
    {photo && <Dialog open onOpenChange={open => { if (!busy && !open) setPhoto(undefined); }}>
      <DialogContent data-clarity-mask="true" className="max-h-[94dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row.label}</DialogTitle>
          <DialogDescription>Check this view of {file.machine.name} · {file.machine.serial}. Verification stores the private original. Save the rental to keep this selection.</DialogDescription>
        </DialogHeader>
        <ImagePreview blob={photo} label={row.label} />
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" type="button" disabled={busy} onClick={() => setPhoto(undefined)}>Discard</Button>
          <Button type="button" disabled={busy} onClick={() => void verify()}>{busy ? 'Uploading…' : 'Verify and use'}</Button>
        </div>
      </DialogContent>
    </Dialog>}
  </>;
}

type Props = { org: string; file: Rental; draft: Sheets; edit: Edit; guard: React.MouseEventHandler };

function Slot({ org, file, draft, edit, guard, row }: Props & { row: Requirement }) {
  const [added, setAdded] = useState<Proof[]>([]);
  const editable = file.stage === (row.incoming ? 'returned' : 'draft');
  const value = draft.proofs[row.slot] ?? '';
  const options = [...added, ...row.options];
  const choice = options.find(option => option.id === value);
  const usable = options.filter(opt => opt.valid);
  const policy = ['liability','property'].includes(row.kind);
  const customer = policy && file.terms.customer ? {id:file.terms.customer,name:file.renter || 'this customer'} : undefined;
  const photo = row.kind === 'rental_photo';
  const select = (id: string) => edit('proofs', row.slot, id);
  const url = pathFor({ subject: 'rental', subjectId: file.id });
  return <div className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
    <p className="text-sm font-medium">{row.label} {!row.needed && <span className="text-xs text-muted-foreground">· Optional</span>}</p>
    {editable && <select aria-label={row.label} className={control} value={value} onChange={e => select(e.target.value)}>
      <option value="">{options.length ? 'Select a version' : 'No verified version'}</option>
      {options.map(opt => <option key={opt.id} value={opt.id} disabled={!opt.valid}>
        {opt.title} · v{opt.version} · {opt.document.slice(-6)}{opt.expires && ' · expires ' + opt.expires}{!opt.valid && ' · review'}
      </option>)}
    </select>}
    <div className="flex flex-wrap items-center gap-2">
      {choice && <Link className="text-xs font-medium text-primary hover:underline" onClick={guard}
        to={url + '&document=' + choice.document}>{choice.title} · v{choice.version} {choice.pinned ? '· Linked' : ''}</Link>}
      {choice && choice.valid && !choice.pinned && !editable && (row.incoming ? file.closed : file.out) &&
        <span className="text-xs text-destructive">Link withdrawn</span>}
      {choice && !choice.valid && <span className="text-xs text-destructive">Review required</span>}
      {editable && !photo && !value && usable.length === 1 && <Button type="button" variant="outline" size="sm"
        onClick={() => select(usable[0].id)}>Use {usable[0].title}{usable[0].expires && ' · expires ' + usable[0].expires}</Button>}
      {editable && policy && file.due && options.some(o => !o.valid && o.expires && o.expires < (file.due ?? '')) &&
        <p className="text-xs text-destructive">Coverage expires before the expected return on {file.due}. Add a renewal.</p>}
      {editable && !photo && <InlineDocument org={org} context={{subject:'rental',subjectId:file.id}} customer={customer}
        name={file.machine.name} kinds={[row.kind]} lastDay={row.incoming ? undefined : file.due ?? undefined}
        use={item => { setAdded([item,...added]); select(item.id); }} />}
      {editable && photo && <Capture org={org} file={file} row={row} choose={item => { setAdded([item, ...added]); select(item.id); }} />}
      {photo && choice && <Original key={choice.id} org={org} proof={choice} label={row.label} />}
    </div>
  </div>;
}

export function Evidence(props: Props) {
  const { file, guard } = props;
  const visible = file.requirements.filter(r => r.needed || file.proofs[r.slot] ||
    (r.incoming ? file.stage === 'returned' : file.stage === 'draft'));
  const photos = visible.filter(r => r.kind === 'rental_photo');
  const angles = Array.from(new Set(photos.map(r => r.slot.replace(/^(in|out)/, ''))));
  return <>
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Private evidence</h2>
        <Link to={pathFor({ subject: 'rental', subjectId: file.id })} onClick={guard}
          className="inline-flex items-center gap-2 font-medium text-primary hover:underline"><FolderLock className="size-4" />Open private documents →</Link>
      </div>
      <p className="text-muted-foreground">Use a verified copy on file or add one here. Save the rental to keep your selections.
        Dispatch documents must cover the expected return date.</p>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        {visible.filter(r => r.kind !== 'rental_photo').map(row => <Slot key={row.slot} row={row} {...props} />)}
      </div>
    </section>
    <section className={panel}>
      <h2 className="text-base font-semibold">Inspection photos</h2>
      <p className="text-muted-foreground">Match the same views on return. Include attachments and any new damage. Private JPEG or PNG, up to 10 MB each.</p>
      {angles.map(angle => <div key={angle} className={file.returned ? 'grid gap-3 border-t pt-3 sm:grid-cols-2' : 'border-t pt-3'}>
        {['out', 'in'].map(prefix => {
          const row = photos.find(item => item.slot === prefix + angle);
          return row ? <Slot key={row.slot} row={row} {...props} /> : null;
        })}
      </div>)}
    </section>
  </>;
}
