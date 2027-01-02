import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Desk, Settings } from './contract';

const style = 'block mt-1 w-full rounded-md border bg-background p-2 text-sm';
const norm = (s: string) => s.trim().toLowerCase();

export function ShopRecords({
  desk,
  draft,
  update,
}: {
  desk: Desk;
  draft: Settings;
  update: (v: Partial<Settings>) => void;
}) {
  const id = useId();
  const [team, setTeam] = useState('');
  const [name, setName] = useState('');
  const [proof, setProof] = useState('');
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const aliases = draft.aliases || [];
  const confirmations = draft.confirmations || [];
  const open = desk.slips.filter((s) => s.state === 'held' || s.state === 'draft');
  const spellings = new Set(open.map((s) => s.paper.customer).filter(Boolean));
  const n = open.filter((s) => name.trim() && norm(s.paper.customer) === norm(name)).length;
  const conflict =
    !!name.trim() &&
    (aliases.some((a) => norm(a.name) === norm(name)) ||
      desk.teams.some(
        (t) => t.id !== team && [t.name, t.payer, t.customerName].some((x) => x && norm(x) === norm(name)),
      ));
  return (
    <div className="space-y-3 text-sm">
      <details className="space-y-3 rounded-md border p-3">
        <summary className="cursor-pointer font-medium">Approved customer names · {aliases.length}</summary>
        <p>
          Use an account record to verify each spelling. This lets the employee review matching papers
          together. Original names remain on file.
        </p>
        {aliases.map((a) => (
          <div key={a.name} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
            <div className="min-w-0 break-words">
              {a.name} → {desk.teams.find((t) => t.id === a.teamId)?.payer || 'Verify payer'}
              <p className="text-xs text-muted-foreground">{a.evidence}</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={'Remove alias ' + a.name}
              onClick={() => update({ aliases: aliases.filter((x) => x !== a) })}
            >
              Remove
            </Button>
          </div>
        ))}
        <label className="block">
          Verified payer
          <select className={style} value={team} onChange={(e) => setTeam(e.target.value)}>
            <option value="">Choose a linked team</option>
            {desk.teams
              .filter((t) => t.payer)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} → {t.payer}
                </option>
              ))}
          </select>
        </label>
        <label className="block" htmlFor={id + 'name'}>
          Name as written
          <Input
            id={id + 'name'}
            list={id}
            value={name}
            maxLength={150}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <datalist id={id}>
          {[...spellings].map((s) => (
            <option value={s} key={s} />
          ))}
        </datalist>
        <label className="block" htmlFor={id + 'proof'}>
          Customer verification reference
          <Input
            id={id + 'proof'}
            value={proof}
            maxLength={300}
            onChange={(e) => setProof(e.target.value)}
            placeholder="Account number or signed authorization"
          />
        </label>
        {conflict ? (
          <p role="alert">This name is already in use. Check both accounts before changing anything.</p>
        ) : (
          <p>{n} open papers match this spelling.</p>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={conflict || !name.trim() || !team || !proof.trim()}
          onClick={() => {
            update({ aliases: [...aliases, { teamId: team, name: name.trim(), evidence: proof.trim() }] });
            setName('');
            setProof('');
          }}
        >
          Add approved name
        </Button>
      </details>
      <details className="space-y-3 rounded-md border p-3">
        <summary className="cursor-pointer font-medium">Owner confirmations · {confirmations.length}</summary>
        <p>
          Share the verified answer with the person processing a paper. Name the record that backs it up.
          Saving this note does not clear any holds or create an invoice.
        </p>
        <label className="block">
          Paper to clarify
          <select
            className={style}
            value={ref}
            onChange={(e) => {
              const v = e.target.value;
              setRef(v);
              setNote(confirmations.find((c) => c.reference === v)?.note || '');
            }}
          >
            <option value="">Choose a saved paper</option>
            {open.map((s) => (
              <option key={s.id} value={s.paper.reference}>
                {s.paper.reference} · {s.paper.customer}{' '}
                {confirmations.some((c) => c.reference === s.paper.reference) ? '· Note saved' : ''}
              </option>
            ))}
          </select>
        </label>
        {ref && (
          <>
            <label className="block">
              Evidence and decision
              <textarea
                value={note}
                className={style}
                rows={4}
                maxLength={900}
                onChange={(e) => setNote(e.target.value)}
                placeholder="For example, the dispatch log confirms the service year. Include the log reference."
              />
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!note.trim()}
              onClick={() => {
                update({
                  confirmations: [
                    ...confirmations.filter((c) => c.reference !== ref),
                    { reference: ref, note: note.trim() },
                  ],
                });
                setNote('');
                setRef('');
              }}
            >
              Add confirmation
            </Button>
            {confirmations.some((c) => c.reference === ref) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  update({ confirmations: confirmations.filter((c) => c.reference !== ref) });
                  setNote('');
                  setRef('');
                }}
              >
                Remove confirmation
              </Button>
            )}
          </>
        )}
      </details>
      <p className="text-xs text-muted-foreground">
        Use Save shop settings to publish changes to customer names and confirmations.
      </p>
    </div>
  );
}
