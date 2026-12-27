import { useState } from 'react';
import type { Desk, Paper } from './contract';
import { Button } from '@/components/ui/button';
import { Field } from './Fields';
import { sameVisits } from './matching';
import { money } from './model';

interface Props {
  desk: Desk;
  paper: Paper;
  patch: (changes: Partial<Paper>) => void;
}

export function Visits({ desk, paper, patch }: Props) {
  const [separate, setSeparate] = useState(!!paper.newVisitReason);
  const candidates = sameVisits(desk, paper);
  const ids = new Set(candidates.map((j) => j.id));
  const others = (desk.jobs ?? []).filter((j) => j.equipmentId === paper.equipmentId && !ids.has(j.id));
  if (!candidates.length && !others.length) return null;
  const choose = (workOrderId?: string) => {
    setSeparate(!workOrderId);
    patch({
      workOrderId,
      newVisitReason: undefined,
      lines: paper.lines.map((l) => (l.usage === 'prior' ? { ...l, priorId: undefined } : l)),
    });
  };
  const describe = (job: NonNullable<Desk['jobs']>[number]) => {
    const selected = job.id === paper.workOrderId;
    const movement = desk.priorIssues?.filter((m) => m.workOrderId === job.id) ?? [];
    const sameDay = !!paper.serviceDate && paper.serviceDate === job.serviceDate;
    const reserved = job.reserved && job.reference?.trim().toLowerCase() !== paper.reference.trim().toLowerCase();
    const blocked = job.billed || reserved || !sameDay;
    const available = !blocked && movement.some((m) => m.eligible === true);
    const matchesLine = available && movement.some(
      (m) =>
        m.eligible === true &&
        paper.lines.some(
          (l) => l.itemId === m.itemId && l.stockQuantity === m.quantity && l.source === m.source,
        ),
    );
    // Keep the explicit choice. Ranking never links a visit or consumes a withdrawal.
    const rank = selected ? 0 : blocked ? 4 : matchesLine ? 1 : available ? 2 : 3;
    return { job, selected, movement, reserved, blocked, available, rank };
  };
  const row = ({ job, selected, movement, reserved, blocked, available }: ReturnType<typeof describe>) => {
    return (
      <li key={job.id} className="space-y-1 rounded-md border bg-card p-3">
        {available && !selected && <strong className="block text-primary">Stock available to link</strong>}
        <p>
          <strong>
            {job.serviceDate} · {job.title}
          </strong>{' '}
          {job.reference && '· ' + job.reference}
        </p>
        <p>
          {job.meter != null ? 'Meter ' + job.meter : 'Meter unknown'} ·{' '}
          {job.totalCents != null ? money(job.totalCents) + ' in charges' : 'Charges unknown'} ·{' '}
          {job.billed ? 'Already billed' : reserved ? 'Reserved by another paper' : job.status || 'Completed'}
        </p>
        {job.description && (
          <p className="line-clamp-3 whitespace-pre-wrap break-words text-muted-foreground">{job.description}</p>
        )}
        {!movement.length ? (
          <p>No linked stock withdrawals found.</p>
        ) : (
          movement.map((m) => (
            <p key={m.id}>
              {desk.items.find((i) => i.id === m.itemId)?.name || 'Stock'} · {m.source || 'Location unknown'} ·{' '}
              {m.quantity} taken{' '}
              {m.before != null && m.after != null ? '(' + m.before + ' → ' + m.after + ')' : ''}
              {m.eligible === false ? ' · Unavailable' : ''}
            </p>
          ))
        )}
        {selected ? (
          <strong className="block">Linked to this paper</strong>
        ) : blocked ? (
          <p>
            {job.billed || reserved
              ? 'Check the original before entering another visit.'
              : 'Confirm the full date against the paper or dispatch record to link this visit.'}
          </p>
        ) : (
          <Button variant="outline" size="sm" onClick={() => choose(job.id)}>
            Use this completed visit
          </Button>
        )}
      </li>
    );
  };
  return (
    <section id="paperwork-visits" className="scroll-mt-20 space-y-3 rounded-lg border bg-muted/30 p-3 text-sm">
      <h3 className="font-semibold">Compare completed visits</h3>
      <p>
        Paper · {paper.serviceDate || 'Year or date missing'} ·{' '}
        {paper.meter != null ? (paper.approximate ? 'About ' : 'Meter ') + paper.meter : 'Reading unknown'}
      </p>
      {!!candidates.length && (
        <>
          <p>This machine has a matching visit. Link it or explain why the paper describes different work.</p>
          <ul className="space-y-2">
            {candidates
              .map(describe)
              .sort((a, b) => a.rank - b.rank)
              .map(row)}
          </ul>
        </>
      )}
      {!!others.length && (
        <details open={!paper.serviceDate || undefined}>
          <summary className="cursor-pointer font-medium">Other dates for this machine · {others.length}</summary>
          <ul className="mt-2 max-h-64 space-y-2 overflow-auto">{others.map(describe).map(row)}</ul>
        </details>
      )}
      {(candidates.length > 0 || paper.workOrderId) && (
        <Button size="sm" variant="outline" onClick={() => choose()}>
          This was a separate visit
        </Button>
      )}
      {separate && !paper.workOrderId && !!candidates.length && (
        <Field
          title="Evidence for a separate visit"
          value={paper.newVisitReason ?? ''}
          onChange={(e) => patch({ newVisitReason: e.target.value })}
          hint="Use a dispatch number, second callout or another record that distinguishes this visit."
        />
      )}
    </section>
  );
}
