import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowLeft, Download, Flag, Link2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { VersionPreview } from './Preview';
import { InlineDocument } from './InlineDocument';
import { inbox } from './sources';
import { driveUrl, titleFromFilename } from './intake';
import { change, detail, download, keys, live } from './api';
import { label, panel, RecordPicker, Reviewer } from './Fields';
import {
  actions, canUse, caption, decisions, documentKinds, subjects, track,
  type Change, type Choice, type Context, type DocumentDetail, type Version,
} from './model';

type Use = DocumentDetail['uses'][number];
type Operation = { type: Change; version?: Version; revision: number; use?: Use };
const titles = {
  rename: 'Edit title',
  withdraw: 'Withdraw link', verify: 'Verify this version', reject: 'Reject this version',
  revoke: 'Revoke verification', archive: 'Archive document', link: 'Link this version',
  assign: 'Change responsibility', flag: 'Request office review', clear: 'Clear team notice',
};
const hints = {
  rename: 'Type a custom title to keep it through future scans. Your file in Google Drive stays unchanged.',
  verify: 'Check the original, subject, dates and covered use before verifying.',
  reject: 'Record what is missing or incorrect. Add a new version to correct it.',
  revoke: 'Existing links will show a warning. This version can no longer support new work.',
  archive: 'Remove this record from the active queue. You can still retrieve its files and review history.',
  link: 'Confirm this file covers the record on the date of use. The link keeps this exact version through renewals.',
  assign: 'Choose an active reviewer to follow up. Only owners can review finished paperwork.',
  flag: 'People with access to this record will see “Office review requested.” The document and reason stay private. An open equipment notice can hold up a rental or sale.',
  withdraw: 'Keep the history and remove this use from the record. Other uses and the file verification stay intact.',
  clear: 'Record why the office no longer needs follow-up on this document.',
};

interface Props {
  self?: string;
  org: string;
  id: string;
  context?: Context;
  name: string | null;
  people: Choice[];
  owner: boolean;
  today: string;
  back: () => void;
}

function Action({ op, doc, driveTitle, close, ...props }: Props & {
  op: Operation; doc: DocumentDetail; driveTitle?: string; close: () => void;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [date, setDate] = useState(props.today);
  const { type, version, revision, use } = op;
  const reviewLater = props.self && type === 'assign';
  const target = props.context && ['equipment', 'ticket', 'paper'].includes(props.context.subject) ? props.context : undefined;
  const [customTitle, setCustomTitle] = useState(doc.title);
  const [follow, setFollow] = useState(!!doc.followDriveTitle);
  const invalid = type === 'rename'
    ? follow ? !driveTitle || (doc.followDriveTitle && driveTitle === doc.title)
      : !customTitle.trim() || (!doc.followDriveTitle && customTitle.trim() === doc.title)
    : type === 'link' && version && !canUse(version, date);
  const stale = revision !== doc.revision;

  async function submit(form: HTMLFormElement) {
    if (busy || invalid || stale) return;
    const data = new FormData(form);
    const fields: Record<string, string> = {};
    data.forEach((value, key) => { if (typeof value === 'string' && value.trim()) fields[key] = value.trim(); });
    setBusy(true);
    setError('');
    try {
      const updated = await change(props.org, type, {
        ...fields, ...(type === 'rename' && { followDriveTitle: follow }),
        ...(type === 'link' && target), ...(use && { useId: use.useId }), id: doc.id, revision, versionId: version?.id,
      });
      client.setQueryData([...keys(props.org), 'record', doc.id], updated);
      toast.success('Document updated');
      close();
    } catch {
      setError('Could not save. Check the current version, your access and the selected record. A version can only be linked once per record.');
    } finally {
      setBusy(false);
      void client.invalidateQueries({ queryKey: keys(props.org) });
      void client.invalidateQueries({ queryKey: ['evidence-notice', props.org] });
    }
  }
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
      <DialogContent data-clarity-mask="true" className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{reviewLater ? 'Review later' : titles[type]}{version && ' · v' + version.version}</DialogTitle>
          <DialogDescription>{reviewLater
            ? 'Assign this document to yourself. Set a needed-by date for follow-up in Private documents.'
            : hints[type]}</DialogDescription>
        </DialogHeader>
        <form autoComplete="off" onSubmit={event => { event.preventDefault(); void submit(event.currentTarget); }}>
          <fieldset className="min-w-0 space-y-4" disabled={busy}>
            {type === 'rename' ? (
              <>
                <label htmlFor="private-title" className={label}>Title
                  <Input id="private-title" name="title" required maxLength={120}
                    value={follow && driveTitle ? driveTitle : customTitle}
                    onChange={event => { setFollow(false); setCustomTitle(event.target.value); }} />
                </label>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={follow} disabled={!driveTitle && !follow}
                    onChange={event => setFollow(event.target.checked)} />
                  Follow Drive filename
                </label>
                <p className="text-sm text-muted-foreground">
                  {driveTitle ? 'When selected, the title updates after each folder scan.' :
                    'The filename is unavailable. Check the Drive folder before resuming automatic updates.'}
                </p>
              </>
            ) : type === 'assign' ?
              <Reviewer self={props.self} people={doc.subject === 'paper' ? props.people.filter(person => person.owner) : props.people} initial={doc.assignedTo} due={doc.neededBy} /> : (
              <>
                {use && <p className="break-words text-sm">v{use.version} · {subjects[use.target]} · {use.name} · {use.usedOn}</p>}
                {type === 'link' && (
                  <>
                    {target ? <p className="text-sm">{subjects[target.subject]} · <strong>{props.name}</strong></p>
                      : <RecordPicker org={props.org} owner={props.owner} usage />}
                    <label htmlFor="private-usedOn" className={label}><span>Date of use</span>
                      <Input type="date" required id="private-usedOn" name="usedOn" value={date} onChange={event => setDate(event.target.value)} />
                    </label>
                    {invalid && <p role="alert" className="text-sm text-destructive">Check the effective, expiry and review dates for this version.</p>}
                  </>
                )}
                <label htmlFor="private-note" className={label}><span>{type === 'link' ? 'Use and supporting reference' : 'Private reason or review notes'}</span>
                  <Textarea id="private-note" name="note" minLength={3} maxLength={type === 'link' || use ? 500 : 1000} required />
                </label>
              </>
            )}
            {(error || stale) && <p className="text-sm text-destructive" role="alert">
              {stale ? 'This record changed. Close this window and review the latest version.' : error}
            </p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" type="button" onClick={close}>Cancel</Button>
              <Button type="submit" disabled={!!invalid || stale}
                variant={['reject', 'archive', 'revoke', 'withdraw'].includes(type) ? 'destructive' : 'default'}>
                {busy ? 'Saving…' : type === 'rename' ? 'Save title' : reviewLater ? 'Save for later' : titles[type]}
              </Button>
            </div>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RecordView(props: Props) {
  const { org, id, back, today } = props;
  const { formatDateTime } = useFormatTimestamp();
  const [op, setOp] = useState<Operation>();
  const [pending, setPending] = useState('');
  const query = useQuery({
    ...live, queryKey: [...keys(org), 'record', id], queryFn: () => detail(org, id),
    refetchInterval: q => q.state.data?.driveFolder ? 120000 : false,
  });
  async function retrieve(version: Version) {
    setPending(version.id);
    try { await download(org, id, version); }
    catch { toast.error('Download unavailable. Check the file and your access.'); }
    finally { setPending(''); }
  }
  const doc = query.data;
  const source = useQuery({
    ...live, queryKey: [...keys(org), 'drive-source', id], enabled: !!doc?.driveId, queryFn: () => inbox(org),
    refetchInterval: doc?.driveFolder ? 120000 : false,
  });
  const item = source.data?.items.find(file => file.id === doc?.driveId);
  const driveTitle = item && source.data?.folder === doc?.driveFolder && !source.data?.failed
    ? titleFromFilename(item.name) : undefined;
  const backButton = <Button type="button" variant="ghost" onClick={back}><ArrowLeft />Documents</Button>;
  if (query.isError || !doc) return <div>{backButton}{query.isError ?
    <Button variant="outline" onClick={() => void query.refetch()}>Retry opening document</Button> :
    <p role="status">Loading document…</p>}</div>;
  const status = track(doc, today);
  const open = (type: Operation['type'], version?: Version) => setOp({ type, version, revision: doc.revision });
  return (
    <div className="min-w-0 space-y-4 text-sm [overflow-wrap:anywhere]">
      {backButton}
      <header className={panel}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-muted-foreground">{caption(documentKinds, doc.kind)} · {subjects[doc.subject]}</p>
            <h2 className="text-xl font-semibold">{doc.title}</h2>
            <p>{doc.subjectName}</p>
          </div>
          <strong className="rounded-md bg-muted px-3 py-2">{status.label}</strong>
        </div>
        {doc.driveId && <p className="text-muted-foreground"><a className="font-medium text-primary underline" rel="noopener noreferrer" target="_blank"
          href={driveUrl(doc.driveId)}>Open in Google Drive ↗</a> · Drive permissions apply. {doc.version ? 'The live file may differ from the reviewed copy.' : 'Save and verify a copy to use it on a record.'}</p>}
        {doc.purpose && <p className="whitespace-pre-line">{doc.purpose}</p>}
        <p>Responsible · {doc.assignedName}{doc.neededBy && ' · Needed by ' + doc.neededBy}</p>
        {!doc.archived && !props.people.some(person => person.id === doc.assignedTo && (doc.subject !== 'paper' || person.owner)) &&
          <p className="font-medium text-destructive">This reviewer no longer has access. Reassign the document.</p>}
        {!doc.archived && (
          <div className="flex flex-wrap gap-2">
            {item && doc.driveHash !== item.hash && <InlineDocument org={org} context={{subject:doc.subject,subjectId:doc.subjectId}}
              name={doc.subjectName} renewal={doc} item={item} action={doc.version ? 'Review Drive update' : 'Save a copy from Drive'} />}
            <InlineDocument org={org} context={{subject:doc.subject,subjectId:doc.subjectId}} name={doc.subjectName} renewal={doc}
              action={doc.version ? 'Add renewal' : doc.driveId ? 'Add a private copy' : 'Upload first file'} />
            {doc.driveFolder && doc.driveId && doc.followDriveTitle !== undefined &&
              <Button variant="outline" onClick={() => open('rename')}>Edit title</Button>}
            <Button variant="outline" onClick={() => open('assign')}>{props.self ? 'Review later' : 'Reassign or change due date'}</Button>
            {(!props.self || doc.flagged) && ['equipment', 'ticket'].includes(doc.subject) &&
              <Button variant="outline" onClick={() => open(doc.flagged ? 'clear' : 'flag')}><Flag />
                {doc.flagged ? 'Clear team notice' : 'Request office review'}</Button>}
            {!doc.flagged && <Button variant="ghost" onClick={() => open('archive')}><Archive />Archive</Button>}
          </div>
        )}
        {doc.flagged && <p className="font-medium">Verification leaves the notice active. Clear it here after review. An open equipment notice can hold up a rental or sale.</p>}
      </header>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className={panel} aria-label="File versions">
          <h3 className="text-base font-semibold">File versions ({doc.version})</h3>
          {!doc.version && !doc.driveId && <p>No file yet. Upload the original when you receive it.</p>}
          {doc.versions.map((v, i) => (
            <article key={v.id} className="space-y-3 border-t pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>v{v.version} · {v.decision ? decisions[v.decision] : i === 0 ? 'Awaiting review' : 'Superseded without review'}</strong>
                <Button variant="outline" size="sm" disabled={!!pending} onClick={() => void retrieve(v)}>
                  <Download />{pending === v.id ? 'Checking…' : 'Download v' + v.version}
                </Button>
              </div>
              <VersionPreview org={org} id={doc.id} version={v} />
              <p className="text-muted-foreground">{v.uploadedBy} · {formatDateTime(v.uploadedAt)}
                {' · '}{v.contentType.split('/')[1].toUpperCase()} · {Math.ceil(v.bytes / 1024)} KB</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {v.validFrom && <span>Valid from {v.validFrom}</span>}
                <span>{v.expiresOn ? 'Expires ' + v.expiresOn : 'No expiry recorded'}</span>
                {v.reviewOn && <span>Review {v.reviewOn}</span>}
              </div>
              {v.terms && <p className="whitespace-pre-line">{v.terms}</p>}
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">File fingerprint (SHA-256)</summary><code>{v.sha256}</code>
              </details>
              {!doc.archived && i === 0 && !v.decision && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => open('verify', v)}>Verify version</Button>
                  <Button size="sm" variant="outline" onClick={() => open('reject', v)}>Reject version</Button>
                </div>
              )}
              {v.decision === 'verify' && (
                <div className="flex flex-wrap gap-2">
                  {!doc.archived && !['acquisition', 'rental', 'transport', 'finance'].includes(doc.subject) &&
                  !['acquisition', 'rental', 'transport', 'finance'].includes(props.context?.subject ?? '') &&
                    <Button size="sm" variant="outline"
                    disabled={doc.uses.some(use => !use.withdrawnAt && use.version === v.version && use.target === props.context?.subject &&
                      use.id === props.context.subjectId)} onClick={() => open('link', v)}><Link2 />Link v{v.version}</Button>}
                  <Button size="sm" variant="ghost" onClick={() => open('revoke', v)}>Revoke verification</Button>
                </div>
              )}
            </article>
          ))}
        </section>
        <div className="min-w-0 space-y-4">
          <section className={panel}>
            <h3 className="text-base font-semibold">Where this was used</h3>
            {!doc.uses.length && <p className="text-muted-foreground">{doc.subject === 'finance'
              ? 'Return to the financing record to select this verified version.'
              : doc.subject === 'transport'
              ? 'Choose this version on the trip. Loadout and receipt reviews record the links here.'
              : doc.subject === 'rental'
              ? 'Choose the verified version on the rental. Dispatch and return closeout record the evidence links here.'
              : doc.subject === 'acquisition'
              ? 'Select a verified version on the acquisition or sale checklist. Confirmation records the link here.'
              : 'Link a verified version to a specific use. Renewals keep earlier links intact.'}</p>}
            {doc.uses.map(use => (
              <div key={use.useId} className="space-y-1 border-t pt-3">
                <strong>v{use.version} · {subjects[use.target]} · {use.name}</strong>
                {use.revoked && !use.withdrawnAt && <p className="font-semibold text-destructive">Verification revoked. Review this use.</p>}
                <p>{use.usedOn} · {use.reason}</p>
                <p className="text-xs text-muted-foreground">Linked by {use.actor} · {formatDateTime(use.at)}</p>
                {use.withdrawnAt ? (
                  <div className="rounded-md bg-muted p-2">
                    <p className="font-medium">Withdrawn by {use.withdrawnBy} · {formatDateTime(use.withdrawnAt)}</p>
                    <p>{use.withdrawalReason}</p>
                  </div>
                ) : (
                  <Button size="sm" variant="outline"
                    onClick={() => setOp({ type: 'withdraw', use, revision: doc.revision })}>Withdraw link</Button>
                )}
              </div>
            ))}
          </section>
          <section className={panel}>
            <h3 className="text-base font-semibold">Activity</h3>
            {doc.events.map((entry, i) => (
              <div key={entry.at + i} className="space-y-1 border-t pt-3">
                <strong>{caption(actions, entry.action)}{entry.version && ' · v' + entry.version}</strong>
                <p className="text-muted-foreground">{entry.actor} · {formatDateTime(entry.at)}</p>
                {entry.note && <p className="whitespace-pre-line">{entry.note}</p>}
              </div>
            ))}
          </section>
        </div>
      </div>
      {op && <Action {...props} op={op} doc={doc} driveTitle={driveTitle} close={() => setOp(undefined)} />}
    </div>
  );
}
