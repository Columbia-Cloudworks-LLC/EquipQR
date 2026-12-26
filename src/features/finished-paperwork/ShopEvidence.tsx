import { FileCheck2 } from 'lucide-react';
import type { Desk, Paper } from './contract';

export function ShopEvidence({ desk, paper }: { desk: Desk; paper: Paper }) {
  const approved = desk.settings.confirmations?.find(
    (a) => a.reference.toLowerCase() === paper.reference.trim().toLowerCase(),
  );
  const alias = desk.settings.aliases?.find(
    (a) => a.teamId === paper.teamId && a.name.toLowerCase() === paper.customer.trim().toLowerCase(),
  );
  if (!approved && !alias) return null;
  return (
    <aside
      aria-label="Shop records"
      className="rounded-lg border bg-muted/40 p-4 text-sm [overflow-wrap:anywhere]"
    >
      <h3 className="flex items-center gap-2 font-semibold">
        <FileCheck2 className="size-4" aria-hidden /> Shop records for {paper.reference}
      </h3>
      {alias && (
        <p className="mt-2">
          <strong>Customer match</strong> · {alias.name} →{' '}
          {desk.teams.find((t) => t.id === alias.teamId)?.payer || 'Check payer'} · {alias.evidence}
        </p>
      )}
      {approved && <p className="mt-2 whitespace-pre-wrap">{approved.note}</p>}
      <p className="mt-2 text-xs text-muted-foreground">
        Compare these records with the paper before clearing a hold. Save the supporting reference with your
        decision.
      </p>
    </aside>
  );
}
