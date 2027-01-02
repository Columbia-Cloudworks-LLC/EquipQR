import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { LockKeyhole } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { caption, documentKinds, pathFor } from '@/features/private-evidence/model';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { recordRequest } from './api';
import { ChangeForm, surface } from './Forms';
import { actionTitles } from './entries';
import { actionsFor, dollars, financePath, financeStages, ledgerActions, policy, products, purposes, scopes,
  type FinanceRecord, type LedgerAction } from './model';

const labels: Record<string, string> = {
  reference: 'Reference', day: 'Date', amount: 'Amount', until: 'Good through', principal: 'Principal applied',
  fees: 'Interest and fees', reason: 'Reason', note: 'Note', notes: 'Office notes', opening: 'Opening principal',
  advance: 'Original advance', debtor: 'Legal debtor', lender: 'Secured party', opened: 'Opened',
  scope: 'Scope', collateral: 'Collateral', filing: 'Filing number', jurisdiction: 'Jurisdiction',
  filed: 'Filed', next: 'Next payment', due: 'Payoff due', review: 'Filing review', rental: 'Rental conditions', kind: 'Type',
  slot: 'Evidence',
};

function Attributes({ data }: { data: Record<string,string> }) {
  return <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
    {Object.entries(data).filter(([key]) => labels[key]).map(([key, value]) => {
      const description = ['amount','principal','fees','opening','advance'].includes(key) ? dollars(Math.round(Number(value) * 100)) :
        key === 'scope' ? caption(scopes,value) : key === 'rental' ? caption(policy,value) :
          key === 'kind' ? caption(products,value) : key === 'slot' ? caption(documentKinds,caption(purposes,value)) : value;
      return <div key={key}><dt className="text-xs text-muted-foreground">{labels[key]}</dt>
        <dd className="font-medium">{description}</dd></div>;
    })}
  </dl>;
}

function LedgerHistory({ file, documents, guard }: {
  file: FinanceRecord; documents: string; guard: React.MouseEventHandler;
}) {
  const { formatDateTime } = useFormatTimestamp();
  return <section className={surface}>
    <h2 className="text-base font-semibold">Activity &amp; balances</h2>
    <ol className="divide-y">{file.events.map(event => {
      const proof = file.options.find(item => item.id === event.entry.version);
      return <li key={event.revision} className="space-y-2 py-3">
        <p className="font-medium">{caption(ledgerActions,event.action)} · {event.actor}
          {file.kind !== 'lien' && <span className="ml-2 tabular-nums">Balance {dollars(event.balance)}</span>}</p>
        <p className="text-xs text-muted-foreground">{formatDateTime(event.at)} · v{event.revision}</p>
        <Attributes data={event.entry} />
        {proof && <Link onClick={guard} className="block text-primary" to={documents + '&document=' + proof.document}>
          {proof.title} · v{proof.version} →</Link>}
      </li>;
    })}</ol>
  </section>;
}

export function Ledger({ org, file, saved, refresh }: {
  org: string; file: FinanceRecord; saved: (newFile: FinanceRecord) => void; refresh: () => void;
}) {
  const cache = useQueryClient();
  const [action, setAction] = useState<LedgerAction>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const documents = pathFor({ subject: 'finance', subjectId: file.id });
  const back = financePath + '?equipment=' + file.equipment;
  const actions = actionsFor(file);
  const canLeave = () => !busy && (!action || window.confirm('Leave this entry without saving?'));
  const guard: React.MouseEventHandler = event => { if (!canLeave()) event.preventDefault(); };
  async function save(data: Record<string,string>) {
    if (!action || busy) return;
    setBusy(true); setError('');
    const { version, slot, reason, ...values } = data;
    try {
      const record = await recordRequest(org,action,{
        id: file.id, revision: file.revision, confirmed: 'yes', reason, slot, version,
        ...(action === 'terms' ? { terms: values } : { entry: values }),
      });
      for (const key of ['financing','equipment-trade','rentals','transport','private-evidence']) {
        void cache.invalidateQueries({ queryKey: [key,org], refetchType: 'none' });
      }
      void cache.invalidateQueries({ queryKey: ['service-tag'] });
      saved(record);
      toast.success(ledgerActions[action]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refresh and review this financing record.');
    } finally { setBusy(false); }
  }

  return <article className="space-y-4">
    <nav className="flex flex-wrap gap-4 text-sm font-medium text-primary">
      <Link to={financePath} onClick={guard}>← All financing</Link>
      <Link to={back} onClick={guard}>All claims on this unit</Link>
      <Link to={'/dashboard/equipment/' + file.equipment} onClick={guard}>Equipment →</Link>
      {file.trade && <Link to={'/dashboard/acquisitions?id=' + file.trade} onClick={guard}>Purchase &amp; sale →</Link>}
      <Link to={'/dashboard/rentals?equipment=' + file.equipment} onClick={guard}>Rentals →</Link>
    </nav>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        <p className="flex items-center gap-1 text-sm font-medium text-primary"><LockKeyhole className="size-4" />
          {products[file.kind]} · {financeStages[file.stage]}</p>
        <h1 className="text-2xl font-semibold">{file.name} · {file.lender}</h1>
        <p className="text-sm text-muted-foreground">{[file.serial,file.reference].filter(Boolean).join(' · ')}</p>
      </div>
      <Button variant="outline" disabled={busy} onClick={() => { if (canLeave()) { setAction(undefined); refresh(); } }}>Refresh</Button>
    </header>
    <section className={surface}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {file.kind !== 'lien' && file.stage !== 'void' && <div>
          <p className="text-muted-foreground">Outstanding principal</p>
          <p className="text-2xl font-semibold tabular-nums">{dollars(file.balance)}</p>
        </div>}
        {file.mode !== 'sale' && file.stage !== 'void' && <Link to={documents} onClick={guard} className="font-medium text-primary">
          Open private documents →</Link>}
      </div>
      {file.alerts.length > 0 && <ul className="list-disc space-y-1 rounded-lg bg-muted p-3 pl-8">
        {file.alerts.map(message => <li key={message}>{message}</li>)}
      </ul>}
      {file.mode === 'intake' && <p>Review terms to start tracking payments and lender permissions here. Until then,
        use the rental and sale checklists for consent, payoff and release.</p>}
      {file.mode === 'sale' && <p>Settlement and release evidence are on the completed sale.</p>}
      {file.mode === 'ledger' && file.stage !== 'void' && <p className="text-muted-foreground">
        Verify private documents before selecting a version. Enter only amounts already confirmed by the shop.
        EquipQR sends no funds and makes no filing.</p>}
      {!action && <div className="flex flex-wrap gap-2">
        {actions.map(op => <Button size="sm" key={op} variant={['release','settle','payment'].includes(op) ? 'default' : 'outline'}
          onClick={() => { setError(''); setAction(op); }}>{actionTitles[op]}</Button>)}
      </div>}
    </section>
    {action && <ChangeForm org={org} key={action} file={file} op={action} submit={data => void save(data)} busy={busy}
      error={error} close={() => setAction(undefined)} />}
    <section className={surface}>
      <h2 className="text-base font-semibold">Agreement and collateral</h2>
      <Attributes data={file.terms} />
      {Object.entries({ 'Payoff letter': file.quote, Settlement: file.settlement, 'Written release': file.clearance })
        .filter(([,data]) => Object.keys(data).length > 0).map(([name,data]) =>
          <div key={name} className="space-y-2 border-t pt-3"><h3 className="font-semibold">{name}</h3>
            <Attributes data={data} /></div>)}
      {Object.entries(file.proofs).map(([key,id]) => {
        const doc = file.options.find(option => option.id === id);
        return doc && <div className="flex flex-wrap gap-2" key={key}>
          <span>{caption(documentKinds,doc.kind)}</span>
          <Link to={documents + '&document=' + doc.document} className="font-medium text-primary" onClick={guard}>
            {doc.title} · v{doc.version} →</Link>
          {doc.expires && <span>Expires {doc.expires}</span>}
          {doc.review && <span>Review {doc.review}</span>}
          {(!doc.valid || !doc.pinned) && <span className="text-destructive">Review this version</span>}
        </div>;
      })}
    </section>
    <LedgerHistory file={file} documents={documents} guard={guard} />
  </article>;
}
