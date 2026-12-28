import { useId, useState } from 'react';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { compareCharges, type Approval, type Charge } from './approval';
import { money } from './pricing';

const reason = {
  unsigned: 'There is no signed estimate for this repair.',
  legacy: 'This older approval has no saved payer details. Verify the original agreement.',
  payer: 'The equipment, customer, team or billing destination has changed.',
  source: 'Check the original charge and inventory item. A reference is missing or has changed.',
  lines: 'The proposed charges differ from the signed estimate.',
};

function describe(line: Charge) {
  return (line.description || 'Unnamed charge') + ' · ' + Number(line.quantity.toFixed(6))
    + ' × ' + (line.cents == null ? 'price needed' : money(line.cents));
}

interface Props {
  approval: Approval;
  charges: Charge[];
  busy: boolean;
  canRevise?: boolean;
  signer?: string | null;
  onResolve?: (evidence: string) => void;
}

export function ApprovalCheck({ approval, charges, busy, canRevise, signer, onResolve }: Props) {
  const { formatDateTime } = useFormatTimestamp();
  const [evidence, setEvidence] = useState('');
  const [editing, setEditing] = useState(false);
  const field = useId();
  const { state, revision, latestRevision, latestState, total, proposedCents, lines } = approval;
  const { added, removed, changed } = compareCharges(lines ?? [], charges);
  const review = state === 'review';
  return (
    <section aria-label="Repair approval" data-clarity-mask="true"
      className={'space-y-2 rounded-lg border p-3 text-sm break-words ' + (review ? 'border-amber-500' : '')}>
      <h4 className="font-semibold">
        {review ? 'Review repair approval before invoicing'
          : state === 'matched' ? 'Charges match the signed estimate' : 'Approval evidence recorded'}
      </h4>
      {revision != null && total != null && (
        <p>Signed revision {revision} · <strong>{money(total)}</strong> before tax
          {signer && <> · {signer}</>}
          {approval.decidedAt && <> · <time dateTime={approval.decidedAt}>{formatDateTime(approval.decidedAt)}</time></>}
        </p>
      )}
      {latestRevision !== revision && <p>Estimate {latestRevision} is {latestState}.</p>}
      <p>Proposed subtotal · <strong>{proposedCents == null ? 'Incomplete' : money(proposedCents)}</strong>
        {total != null && proposedCents != null && proposedCents !== total &&
          <> · {money(Math.abs(proposedCents - total))} {proposedCents > total ? 'over' : 'under'} estimate</>}
      </p>
      {approval.reason && <p>{reason[approval.reason]}</p>}
      {lines && (
        <>
          <ul className="list-disc space-y-1 pl-5">
            {changed.map(({ before, after }, i) => <li key={'change' + i}>Changed {describe(before)} → {describe(after)}</li>)}
            {removed.map((line, i) => <li key={'remove' + i}>Removed {describe(line)}</li>)}
            {added.map((line, i) => <li key={'add' + i}>Added {describe(line)}</li>)}
          </ul>
          <details>
            <summary className="cursor-pointer font-medium">Signed charges ({lines.length})</summary>
            <ul>{lines.map((line, i) => <li key={i}>{describe(line)}</li>)}</ul>
          </details>
        </>
      )}
      {state === 'resolved' && <p>Reviewed {approval.reviewedAt && formatDateTime(approval.reviewedAt)}.
        The original estimate is unchanged.</p>}
      {approval.evidence && <p className="whitespace-pre-wrap">Evidence · {approval.evidence}</p>}
      {review && (
        <>
          <p>Check the charges. {canRevise && 'Use Revise estimate before closing the work order to request fresh approval. '}
            {onResolve ? 'Record separate evidence only if the customer authorized these charges.'
              : 'Ask the shop owner to verify separate approval.'}</p>
          {onResolve && (editing ? (
            <div className="space-y-2">
              <label htmlFor={field}>Who approved these charges, when, and where is the evidence?</label>
              <Textarea id={field} value={evidence} maxLength={1000} disabled={busy}
                onChange={e => setEvidence(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" disabled={busy || evidence.trim().length < 5}
                  onClick={() => onResolve(evidence.trim())}>Save approval evidence</Button>
                <Button type="button" size="sm" variant="ghost" disabled={busy}
                  onClick={() => { setEvidence(''); setEditing(false); }}>Cancel</Button>
              </div>
            </div>
          ) : <Button type="button" size="sm" variant="outline" disabled={busy}
            onClick={() => setEditing(true)}>Record approval evidence</Button>)}
        </>
      )}
    </section>
  );
}
