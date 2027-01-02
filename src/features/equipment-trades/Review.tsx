import { InlineDocument, type Picked } from '@/features/private-evidence/InlineDocument';
import { useState, useId } from 'react';
import { BadgeCheck, ClipboardList, FileLock2, History } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { pathFor, documentKinds, caption } from '@/features/private-evidence/model';
import { activity, calculate, usd, type Draft, type FileRecord, type Fields } from './model';

const block = 'min-w-0 space-y-3 rounded-xl border bg-card p-4 text-sm';
function amount(n: number) {
  return Number.isFinite(n) ? usd(n) : 'Check amount';
}

export function Totals({ draft, sale }: { draft: Draft; sale: boolean }) {
  const value = calculate(draft);
  const rows = [
    ['Landed cost', amount(value.landed)], ['Reconditioning', amount(value.work)],
    ['Total invested', amount(value.invested)],
  ];
  if (sale) rows.push(['Due after trade and tax', draft.sale.price ? amount(value.due) : '—'],
    ['Gross margin', draft.sale.price ? amount(value.margin) : '—']);
  return <section className={block}>
    <h2 className="flex items-center gap-2 font-semibold"><ClipboardList className="size-4" />Private cost sheet</h2>
    <dl className="divide-y tabular-nums">
      {rows.map(([label, value]) =>
        <div key={label} className="flex flex-wrap justify-between gap-2 py-2">
          <dt className="text-muted-foreground">{label}</dt><dd className="font-semibold">{value}</dd>
        </div>)}
    </dl>
    <p className="text-xs text-muted-foreground">USD · Blank costs count as zero. {sale &&
      'Margin uses selling price less total invested. Tax and surcharges pass through. Trade credit reduces cash due.'}</p>
  </section>;
}

type Requirement = FileRecord['requirements'][number];

function ProofField({ org, file, row, value, disabled, choose, documents }: {
  org: string; file: FileRecord;
  row: Requirement; value: string; disabled: boolean; documents?: string; choose: (id: string) => void;
}) {
  const id = useId();
  const [added,setAdded] = useState<Picked[]>([]);
  const options = [...added,...row.options];
  const picked = options.find(option => option.id === value);
  const valid = options.filter(option => option.valid || option.id === value);
  return <div className="min-w-0 space-y-1.5">
    <label className="flex items-center gap-2 font-medium" htmlFor={id}>
      {picked?.pinned && <BadgeCheck className="size-4 shrink-0 text-primary" />}{row.label}
    </label>
    <select className="h-10 w-full min-w-0 rounded-md border bg-background px-2" id={id}
      value={value} disabled={disabled} onChange={e => choose(e.target.value)}>
      <option value="">Choose a verified version</option>
      {valid.map(option => <option key={option.id} value={option.id} disabled={!option.valid}>
        {option.valid ? '' : 'Check file · '}{option.caption}
      </option>)}
    </select>
    {!disabled && <InlineDocument org={org} context={{subject:'acquisition',subjectId:file.id}} name={file.name}
      kinds={row.kinds} firstDay={(row.side === 'sale' ? file.soldOn : file.day) ?? undefined} imageOnly={row.slot === 'plate'}
      use={item => { setAdded([item,...added]); choose(item.id); }} />}
    {value && !picked?.valid && <p className="text-destructive">Review this version and its dates.</p>}
    {picked && <p className="break-words text-xs">{picked.pinned ? 'Linked · ' : ''}{picked.caption}</p>}
    {picked && documents && <Link className="inline-block text-xs font-medium text-primary hover:underline"
      to={documents + '&document=' + encodeURIComponent(picked.document)}>Review original and versions →</Link>}
    {!value && <p className="text-xs text-muted-foreground">Accepts {row.kinds.map(key => caption(documentKinds, key)).join(', ')}{row.slot === 'plate' && ' (JPG or PNG)'}.</p>}
  </div>;
}

export function Evidence({ org, file, selected, update, correcting, dirty }: {
  org: string;
  file: FileRecord; selected: Fields; update: (fields: Fields) => void; correcting: boolean; dirty: boolean;
}) {
  const documents = pathFor({ subject: 'acquisition', subjectId: file.id });
  const closed = file.stage === 'released' || file.stage === 'cancelled';
  return <section className={block}>
    <h2 className="flex items-center gap-2 font-semibold"><FileLock2 className="size-4" />Private evidence</h2>
    <p className="text-xs text-muted-foreground">Save the dates and financing choices first. Use a verified version or add a file here. Save to keep the selection.</p>
    {dirty ? <p className="font-medium">Save before opening documents.</p> :
      <Link className="inline-block font-semibold text-primary hover:underline"
        to={documents}>Open private documents →</Link>}
    {(['acquisition', 'sale'] as const).map(side => {
      const rows = file.requirements.filter(row => row.side === side);
      if (!rows.length) return null;
      const committed = side === 'acquisition' ? file.stage !== 'draft' : file.stage !== 'selling';
      return <div key={side} className="space-y-3 border-t pt-3">
        <h3 className="font-semibold">{side === 'acquisition' ? 'Purchase' : 'Sale'} evidence</h3>
        {rows.map(row => <ProofField org={org} file={file} key={row.slot} row={row} value={selected[row.slot] ?? ''}
          disabled={closed || committed !== correcting} documents={dirty || correcting ? undefined : documents}
          choose={id => update({ ...selected, [row.slot]: id })} />)}
      </div>;
    })}
  </section>;
}

export function Activity({ file }: { file: FileRecord }) {
  const { formatDateTime } = useFormatTimestamp();
  return <details className={block}>
    <summary className="cursor-pointer font-medium"><History className="mr-2 inline size-4" />Activity ({file.history.length})</summary>
    {file.history.map(item => <div key={item.revision} className="border-t pt-2 [overflow-wrap:anywhere]">
      <p className="font-semibold">{activity[item.action] ?? item.action}</p>
      <p className="text-xs text-muted-foreground">{item.actor} · {formatDateTime(item.at)}</p>
      {item.reason && <p>{item.reason}</p>}
    </div>)}
  </details>;
}
