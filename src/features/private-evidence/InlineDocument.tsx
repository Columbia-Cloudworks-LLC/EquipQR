import { useCallback, useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { change, keys } from './api';
import { canUse, caption, documentKinds, creationKinds, type Context, type Summary, type Version } from './model';
import { extractDates, suggest, type DriveItem, type Dates, type Selection } from './intake';
import { fileDocument, fromDrive } from './sources';
import { control, label, pair } from './Fields';
import { FileChoice } from './FileChoice';
import { Preview } from './Preview';

export type Picked = { id: string; document: string; title: string; version: number; bytes: number;
  contentType: string; valid: boolean; pinned: boolean; expires: string | null; review: string | null;
  starts: string | null; kind: string; caption: string };
type Props = {
  org: string; context: Context; name: string; kinds?: string[]; action?: string;
  customer?: { id: string; name: string }; firstDay?: string; lastDay?: string; imageOnly?: boolean;
  use?: (picked: Picked) => void; renewal?: Summary; item?: DriveItem; link?: boolean;
};

export function DateFields({ dates, edit }: { dates: Dates; edit: (value: Dates) => void }) {
  const prefix = useId();
  return <div className={pair}>
    <label htmlFor={prefix+'-start'} className={label}>Valid from<Input id={prefix+'-start'} type="date" value={dates.validFrom ?? ''}
      onChange={e => edit({ ...dates,validFrom:e.target.value })} /></label>
    <label htmlFor={prefix+'-end'} className={label}>Expires on<Input id={prefix+'-end'} type="date" value={dates.expiresOn ?? ''}
      onChange={e => edit({ ...dates,expiresOn:e.target.value })} /></label>
    <details className="sm:col-span-2">
      <summary className="cursor-pointer text-sm text-muted-foreground">Next review and coverage limits</summary>
      <label htmlFor={prefix+'-review'} className={label}>Next review<Input id={prefix+'-review'} type="date" value={dates.reviewOn ?? ''}
        onChange={e => edit({ ...dates,reviewOn:e.target.value })} /></label>
      <label htmlFor={prefix+'-coverage'} className={label}>Coverage or limitations<Textarea id={prefix+'-coverage'} maxLength={600} value={dates.terms ?? ''}
        onChange={e => edit({ ...dates,terms:e.target.value })} /></label>
    </details>
  </div>;
}

export function InlineDocument(props: Props) {
  const [open,setOpen] = useState(false);
  return <>
    <Button size="sm" type="button" variant="outline" onClick={() => setOpen(true)}>
      <Plus />{props.action ?? 'Add document'}
    </Button>
    {open && <Editor {...props} close={() => setOpen(false)} />}
  </>;
}

function Editor({ org, context, name, kinds, firstDay, lastDay, use: select, renewal, customer, imageOnly, link, close, item }: Props & { close: () => void }) {
  const prefix = useId();
  const cache = useQueryClient();
  const [selection,setSelection] = useState<Selection>();
  const [picker,setPicker] = useState(false);
  const [busy,setBusy] = useState(false);
  const [missing,setMissing] = useState(false);
  const [ready,setReady] = useState(false);
  const [error,setError] = useState('');
  const [kind,setKind] = useState(renewal?.kind ?? (kinds?.length === 1 ? kinds[0] : ''));
  const [title,setTitle] = useState(renewal?.title ?? (kind ? caption(documentKinds,kind) + ' · ' + name : '').slice(0,120));
  const [dates,setDates] = useState<Dates>({});
  const [reuse,setReuse] = useState(!!customer);
  const [note,setNote] = useState('');
  const [due,setDue] = useState('');
  const { timeZone } = useFormatTimestamp();
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date());
  const [date,setDate] = useState(firstDay || today);
  const onReady = useCallback(() => setReady(true),[]);
  const target = reuse && customer ? { subject:'customer' as const, subjectId:customer.id } : context;
  const options = kinds ?? creationKinds(context.subject).map(([key]) => key);
  const checkDay = (day: string) => canUse({ decision:'verify',validFrom:dates.validFrom || null,
    expiresOn:dates.expiresOn || null,reviewOn:dates.reviewOn || null },day);
  const invalid = !missing && (link || select) && (!date || !checkDay(date) || !checkDay(lastDay || date));
  const valid = !!title.trim() && !!kind;
  async function save(review: boolean) {
    if (busy || !valid || (review && (invalid || !ready || note.trim().length < 3))) return;
    setBusy(true); setError('');
    try {
      if (missing) {
        await change(org,'create',{ ...target,kind,title,neededBy:due || undefined });
        toast.success('Tracked as missing. No customer message was sent.');
      } else if (selection) {
        const { doc, version } = await fileDocument(org,selection,{ target,kind,title,dates,renewal },false,review ? note.trim() : undefined);
        if (review && version) {
          if (link) {
            try {
              await change(org,'link',{ id:doc.id,revision:doc.revision,versionId:version.id,...context,usedOn:date,note:note.trim() });
            } catch { throw new Error('Verified. Open Private documents to finish linking this version.'); }
          }
          select?.(toOption(doc,version));
        }
        toast.success(review ? select ? 'Verified and selected. Save this record to keep the selection.' :
          link ? 'Verified and linked' : 'Document verified' : 'Saved for review');
      }
      close();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save the document.'); }
    finally { void cache.invalidateQueries({queryKey:keys(org)}); setBusy(false); }
  }
  async function read() {
    const file = selection?.file;
    if (!file) return;
    setBusy(true); setError('');
    try {
      const text = await import('./readDocument').then(module => module.extractText(file));
      const guess = suggest({ ...selection,text },{ records:[],hashes:[] },[]);
      if (!kind && options.includes(guess.kind)) setKind(guess.kind);
      const found = extractDates(text);
      setDates({ ...found,...dates });
      toast.success('Check the suggested dates and type against the original.');
    } catch { setError('Could not read the file. Enter details by hand.'); }
    finally { setBusy(false); }
  }
  return <Dialog open modal={!picker} onOpenChange={show => { if (!show && !busy && !picker) close(); }}>
    <DialogContent size="lg" data-clarity-mask="true" onInteractOutside={event => event.preventDefault()}>
      <DialogHeader>
        <DialogTitle>{renewal ? 'Add a copy' : missing ? 'Track a missing document' : 'Add document'}</DialogTitle>
        <DialogDescription>{name} · {context.subject === 'paper' ? 'Owner only' : 'Owners and admins only'}</DialogDescription>
      </DialogHeader>
      <fieldset disabled={busy} className="min-w-0 space-y-3 text-sm">
        {!renewal && !selection && <Button size="sm" variant="link" type="button" onClick={() => setMissing(!missing)}>
          {missing ? 'I have the file' : 'Track as missing'}</Button>}
        {!selection && item && <Button type="button" disabled={busy} onClick={async () => {
          setBusy(true); setError('');
          try { setSelection({file:await fromDrive(org,item),name:item.name,driveId:item.id}); }
          catch { setError('File unavailable. Refresh the Drive inbox and try again.'); }
          finally { setBusy(false); }
        }}>{busy ? 'Opening…' : 'Preview ' + item.name}</Button>}
        {!missing && !selection && !item && <FileChoice onPicker={setPicker} accept={imageOnly ? 'image/jpeg,image/png' : undefined} onChoose={([item]) => {
          setSelection(item); setReady(false);
          const guess = suggest(item,{ records:[],hashes:[] },[]);
          if (!title) setTitle(guess.title);
          if (!kind && options.includes(guess.kind)) setKind(guess.kind);
        }} />}
        {selection?.file && <>
          <Preview file={selection.file} ready={onReady} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => void read()}>Read first 5 pages on this device</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setSelection(undefined); setDates({}); setReady(false); setNote(''); }}>Change file</Button>
          </div>
        </>}
        {customer && <label className="flex items-center gap-2"><input type="checkbox" checked={reuse} onChange={e => setReuse(e.target.checked)} />
          Save for {customer.name} so other rentals can use it</label>}
        {options.length > 1 && !renewal && <label className={label}>Document type
          <select className={control} value={kind} onChange={e => setKind(e.target.value)}>
            <option value="">Choose a type</option>
            {options.map(key => <option value={key} key={key}>{caption(documentKinds,key)}</option>)}
          </select></label>}
        <label htmlFor={prefix+'-title'} className={label}>Title<Input id={prefix+'-title'} maxLength={120} value={title} disabled={!!renewal} onChange={e => setTitle(e.target.value)} /></label>
        {missing ? <label htmlFor={prefix+'-due'} className={label}>Needed by<Input id={prefix+'-due'} type="date" value={due} onChange={e => setDue(e.target.value)} /></label> :
          selection && <>
            <DateFields dates={dates} edit={setDates} />
            {link && <label htmlFor={prefix+'-use'} className={label}>Date of use<Input id={prefix+'-use'} type="date" value={date} onChange={e => setDate(e.target.value)} /></label>}
            {invalid && <p role="alert">Check coverage from {date} through {lastDay || date}. Review must be after that period.</p>}
            <label htmlFor={prefix+'-note'} className={label}>What did you check? {link && 'Include the use and reference.'}
              <Textarea id={prefix+'-note'} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="Check names, identifiers, dates and covered use before verifying." /></label>
            <p className="text-xs text-muted-foreground">Saving keeps a private copy even if the original changes.</p>
          </>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          {missing ? <Button type="button" disabled={!valid} onClick={() => void save(false)}>Track missing file</Button>
          : selection && <>
            <Button type="button" disabled={!valid} variant="outline" onClick={() => void save(false)}>Save for review</Button>
            <Button type="button" disabled={!valid || !ready || !!invalid || note.trim().length < 3} onClick={() => void save(true)}>
              {busy ? 'Working…' : select || link ? 'Verify and use' : 'Verify and save'}</Button>
          </>}
        </div>
      </fieldset>
    </DialogContent>
  </Dialog>;
}
function toOption(doc: Summary, version: Version): Picked {
  return { id:version.id,document:doc.id,version:version.version,title:doc.title,kind:doc.kind,
    bytes:version.bytes,contentType:version.contentType,starts:version.validFrom,expires:version.expiresOn,review:version.reviewOn,
    pinned:false,valid:true,caption:doc.title + ' · v' + version.version };
}
