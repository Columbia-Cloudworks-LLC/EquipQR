import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';
import { orgLinks } from '@/components/settings/settingsRoutes';
import { batchInProgress } from './model';
import { Button } from '@/components/ui/button';
import type { Desk, Slip } from './contract';
import { matchPapers, saveSlip } from './api';
import { proposeFromNotes } from './importPaper';
import { approvedTeams } from './matching';
import { Field } from './Fields';
import { packageCount } from './proposal';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';

function unresolvedPayers(desk: Desk) {
  const grouped = new Map<string, Slip[]>();
  const unknown = new Map<string, number>();
  for (const slip of desk.slips) {
    const paper = slip.paper;
    if (
      slip.workOrderId ||
      paper.disposition !== 'invoice' ||
      !paper.holds.includes('Customer or payer') ||
      (slip.state !== 'draft' && slip.state !== 'held')
    )
      continue;
    const candidates = approvedTeams(desk.teams, paper.customer, desk.settings.aliases);
    const team = candidates.length === 1 ? candidates[0] : undefined;
    if (!team?.payer || (paper.teamId && team.id !== paper.teamId)) {
      const label = paper.customer.trim() || 'Unknown name';
      unknown.set(label, (unknown.get(label) ?? 0) + 1);
    } else {
      const list = grouped.get(team.id) ?? [];
      list.push(slip);
      grouped.set(team.id, list);
    }
  }
  return { grouped, unknown };
}

interface Props {
  desk: Desk;
  org: string;
  update: (d: Desk) => void;
  refresh: () => Promise<Desk>;
}

export function StackActions({ org, desk, update, refresh }: Props) {
  const { formatDateTime } = useFormatTimestamp();
  const { currentOrganization } = useOrganization();
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { grouped, unknown } = useMemo(() => unresolvedPayers(desk), [desk]);
  const proposals = useMemo(
    () =>
      desk.slips.flatMap((s) => {
        if (s.workOrderId || s.paper.lines.length || !['draft', 'held'].includes(s.state)) return [];
        const proposed = proposeFromNotes(s.paper);
        return proposed ? [{ slip: s, proposed }] : [];
      }),
    [desk],
  );
  async function match(teamId: string, slips: Slip[]) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      update(
        await matchPapers(
          org,
          teamId,
          slips.map(({ id, revision }) => ({ id, revision })),
          evidence[teamId].trim(),
        ),
      );
      setMessage('Customer verified on ' + slips.length + ' papers. Other holds remain in place.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Refresh the stack to check the saved matches.');
    } finally {
      setBusy(false);
    }
  }
  async function prepare() {
    if (busy) return;
    setBusy(true);
    let count = 0;
    try {
      for (const { slip, proposed } of proposals) {
        setMessage('Preparing ' + slip.paper.reference + ' · ' + count + ' of ' + proposals.length + ' saved');
        await saveSlip(org, slip.id, slip.revision, { ...slip.paper, ...proposed });
        count++;
      }
      setMessage(count + ' drafts prepared. Open each paper to check the suggested lines.');
    } catch (e) {
      setMessage(
        'Stopped after ' +
          count +
          ' drafts. ' +
          (e instanceof Error ? e.message : 'Check your connection.') +
          ' Refresh to resume with remaining papers.',
      );
    } finally {
      await refresh().catch(() => setMessage('Refresh the stack to see which papers were prepared.'));
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
        <p>
          Service recorded · {desk.slips.filter((s) => s.workOrderId).length} · Internal ·{' '}
          {desk.slips.filter((s) => s.state === 'internal').length}
        </p>
        <p>
          {desk.sync?.lastCheck
            ? 'Last QuickBooks batch for this shop · ' + formatDateTime(desk.sync.lastCheck)
            : 'No completed QuickBooks batch for this shop yet'}
        </p>
      </div>
      {batchInProgress(desk.sync) ? (
        <p role="status">QuickBooks is checking the shop’s invoices. This stack updates automatically.</p>
      ) : (
        desk.sync?.issue && (
          <p role="alert">
            {isOrgAdminRole(currentOrganization?.userRole) ? (
              <>
                {desk.sync.issue}{' '}
                <Link className="font-medium underline" to={orgLinks.integrations}>Check integrations</Link>
              </>
            ) : (
              <>The invoice check didn’t finish. Ask the shop owner or an admin with QuickBooks access to check the connection.</>
            )}
          </p>
        )
      )}
      {!!proposals.length && (
        <details className="rounded-lg border bg-card p-3">
          <summary className="cursor-pointer font-semibold">
            Prepare saved notes · {proposals.length} papers
          </summary>
          <p className="mt-2">
            Suggest lines on empty drafts only. Original notes stay intact. No stock, service or invoice is
            recorded.
          </p>
          <ul className="my-2 max-h-40 divide-y overflow-auto">
            {proposals.map(({ slip, proposed }) => (
              <li key={slip.id} className="py-1">
                {slip.paper.reference} · {proposed.lines.length} suggestions · {packageCount(proposed.lines)}{' '}
                materials
              </li>
            ))}
          </ul>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void prepare()}>
            Propose lines for {proposals.length} saved papers
          </Button>
        </details>
      )}
      {!!(grouped.size + unknown.size) && (
        <details className="rounded-lg border bg-card p-3">
          <summary className="cursor-pointer font-semibold">
            Review customer names · {grouped.size} verified groups · {unknown.size} unresolved names
          </summary>
          {[...grouped].map(([teamId, slips]) => {
            const team = desk.teams.find((t) => t.id === teamId);
            return (
              <div className="my-3 space-y-2 rounded-md border p-3" key={teamId}>
                <h3 className="font-semibold">
                  Bill to {team?.payer} · {team?.name}
                </h3>
                {slips.map((s) => (
                  <p key={s.id}>
                    {s.paper.reference} · {s.paper.customer}
                  </p>
                ))}
                <Field
                  title={'How did you verify ' + team?.payer + '?'}
                  value={evidence[teamId] ?? ''}
                  onChange={(e) => setEvidence({ ...evidence, [teamId]: e.target.value })}
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || !evidence[teamId]?.trim()}
                  onClick={() => void match(teamId, slips)}
                >
                  Confirm customer for {slips.length} papers
                </Button>
              </div>
            );
          })}
          {!!unknown.size && (
            <div className="mt-2 space-y-2">
              <p>
                The shop owner can verify these names in Shop setup and link the billing customer. The papers stay
                on hold until then.
              </p>
              <p className="break-words text-muted-foreground">
                {[...unknown]
                  .sort()
                  .map(([name, n]) => name + ' (' + n + ')')
                  .join(' · ')}
              </p>
            </div>
          )}
        </details>
      )}
      {message && (
        <p role="status" className="rounded-md border p-3">
          {message}
        </p>
      )}
    </div>
  );
}
