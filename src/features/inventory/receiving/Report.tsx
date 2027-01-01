import { proposal, missingPacket } from './economics';
import { Quotes } from './Quotes';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { getJob } from './client';
import { sourceCsv, ownerCsv, closeout, person, decisionSummary } from './ownerCsv';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { downloadCsv, filenameWithDate } from '@/utils/exportUtils';
import { allocation, dollars, saleOptions, completeCosts, summarize, variance, type Work } from './model';
import { Field, grid, panel, row } from './Controls';

export function Report({ w, choose }: { w: Work; choose: (id: string) => void }) {
  const { formatDateTime } = useFormatTimestamp();
  const [container, setContainer] = useState('');
  const lots = w.data.lots.filter((l) => !container || l.container === container);
  const s = summarize(lots);
  const status = closeout(w.job, w.data, w.online, container);
  const ids = new Set(lots.map((l) => l.id));
  const offers = lots.flatMap((l) => {
    const best = saleOptions(l)[0];
    return l.proceeds == null &&
      allocation(l).sell &&
      l.decision &&
      completeCosts(l.decision) &&
      best &&
      best.net > allocation(l).net
      ? [{ tag: l.tag, channel: best.channel, net: best.net, extra: best.net - allocation(l).net }]
      : [];
  });
  const download = (summary: boolean | 'source') =>
    void w.run(async () => {
      // Check device sign-off and closure again. Never stamp a cached export final.
      const data = w.online ? await getJob(w.user, w.org, w.job.id) : w.data;
      const job = data.jobs.find((j) => j.id === w.job.id);
      if (!data.manager || !job) throw Error('Refresh receiving access first.');
      const selected = data.lots.filter((l) => !container || l.container === container);
      const checked = closeout(job, data, w.online, container);
      const csv =
        summary === 'source'
          ? sourceCsv(job.title, checked)
          : summary
            ? decisionSummary(job.title, selected, checked)
            : ownerCsv(job.title, selected, new Date().toISOString().slice(0, 10), checked);
      downloadCsv(
        csv,
        filenameWithDate(
          'receipt-' +
            (summary === 'source' ? 'source' : summary ? 'summary' : 'decisions') +
            '-' +
            checked.status.toLowerCase(),
          'csv'
        )
      );
    });
  return (
    <div className="space-y-4">
      <header className={row + ' justify-between'}>
        <div>
          <h2 className="text-xl font-semibold">{w.job.title} · Owner report</h2>
          <p className="text-sm">
            {w.data.asOf ? formatDateTime(w.data.asOf) : 'Cached snapshot'} · {lots.length}{' '}
            {lots.length === 1 ? 'lot' : 'lots'} · {s.open} awaiting approval
          </p>
        </div>
        <Field
          label="Container · blank for all"
          value={container}
          options={['', ...w.job.containers]}
          onChange={setContainer}
        />
        <Button
          onClick={() => download(true)}
          disabled={w.busy || w.manifestSaving || (!lots.length && !status.sourceRows.length)}
        >
          Download summary
        </Button>
        <Button
          onClick={() => download(false)}
          disabled={w.busy || w.manifestSaving || (!lots.length && !status.sourceRows.length)}
        >
          Download owner CSV
        </Button>
        {!!status.sourceRows.length && (
          <Button onClick={() => download('source')} disabled={w.busy || w.manifestSaving}>
            Download source rows
          </Button>
        )}
      </header>
      {status.conflicts.length > 0 && (
        <div role="alert" className="space-y-1">
          <h3 className="font-semibold">Conflicting tags</h3>
          <ul className="divide-y">
            {status.conflicts.map(({ id, tag, summary }) => (
              <li key={id} className={row + ' justify-between py-2'}>
                <span className="min-w-0 [overflow-wrap:anywhere]">{summary}</span>
                <Button variant="outline" className="min-h-11" aria-label={'Review ' + tag} onClick={() => choose(id)}>
                  Review
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!!status.sourceRows.length && (
        <p>
          {status.activeRows.length} manifest {status.activeRows.length === 1 ? 'row' : 'rows'} ·{' '}
          {['posted', 'skipped', 'failed', 'pending']
            .map((state) => status.activeRows.filter((r) => r.state === state).length + ' ' + state)
            .join(' · ')}
          {status.sourceRows.length > status.activeRows.length && (
            <> · {status.sourceRows.length - status.activeRows.length} superseded rows in history</>
          )}
        </p>
      )}
      {status.status === 'Final' ? (
        <p className="font-semibold">
          Final · All containers closed, labels verified and devices signed off.
        </p>
      ) : (
        <p className="rounded-md border border-amber-500 p-3">
          Preliminary · {status.open.length} open {status.open.length === 1 ? 'container' : 'containers'} ·{' '}
          {status.devices} active {status.devices === 1 ? 'device' : 'devices'} ·{' '}
          {status.unchecked} {status.unchecked === 1 ? 'lot needs' : 'lots need'} approval or labels.{' '}
          {status.blockers.map(reason => <span key={reason} className="block font-medium">{reason}</span>)}
        </p>
      )}
      <div className={grid}>
        <div className={panel}>
          Avoided purchases
          <h3 className="text-xl font-bold">{!s.priced && s.unknownCost ? 'Unknown' : dollars(s.avoided)}</h3>
          <p>
            {s.priced}/{s.priced + s.unknownCost} priced · {s.unknownCost} shop{' '}
            {s.unknownCost === 1 ? 'lot' : 'lots'} missing a replacement price
          </p>
        </div>
        <div className={panel}>
          Projected net · unsold<h3 className="text-xl font-bold">{dollars(s.net)}</h3>
          <p>Excludes cancellations, returns and {s.unknownNet} incomplete estimates</p>
        </div>
        <div className={panel}>
          Actual net · sold<h3 className="text-xl font-bold">{dollars(s.actual)}</h3>
          <p>Reported proceeds less refunds and additional return costs</p>
        </div>
      </div>
      {s.priced + s.unknownCost > 0 && <Quotes w={w} lots={lots} />}
      {lots.some((l) => proposal(l)) && (
        <aside className={panel}>
          <h3 className="font-semibold">Sale proposals · owner approval required</h3>
          <p>Pending proposals stay on hold and are excluded from projected proceeds.</p>
          {lots.map((l) => {
            const q = proposal(l);
            return (
              q && (
                <p key={l.id}>
                  {l.tag} · {l.proposal?.sell} {l.unit} · {q.channel} net{' '}
                  {q.net === 'Unknown' ? 'Unknown' : dollars(+q.net)} · Best net {q.best} · {q.costs} ·{' '}
                  {q.comparison} {q.date}
                </p>
              )
            );
          })}
        </aside>
      )}
      {lots.some((l) => missingPacket(l).length) && (
        <aside className={panel}>
          <h3 className="font-semibold">Seller packets to complete</h3>
          {lots
            .filter((l) => missingPacket(l).length)
            .map((l) => (
              <p key={l.id}>
                <a
                  className="underline"
                  href={'/dashboard/inventory/receiving?job=' + w.job.id + '&view=Decisions&lot=' + l.id}
                >
                  {l.tag} · {missingPacket(l).join(' · ')}
                </a>
              </p>
            ))}
        </aside>
      )}
      {!!offers.length && (
        <aside className={panel}>
          <h3 className="font-semibold">Higher net alternatives</h3>
          {offers.map((o) => (
            <p key={o.tag}>
              {o.tag} · {o.channel} {dollars(o.net)} · {dollars(o.extra)} more than selected
            </p>
          ))}
        </aside>
      )}
      <div className={panel}>
        {[...s.balances].map(([unit, b]) => (
          <div key={unit} className="space-y-1 rounded-md border p-3 text-sm">
            <p className="font-medium">Current stock · {unit}</p>
            <p>
              {b.available} available · {b.issued} issued · {b.reserved} reserved for shop · {b.awaiting}{' '}
              awaiting labels
            </p>
            <p>
              {b.forSale} reserved for sale · {b.toShip} sold awaiting shipment · {b.shipped} shipped less
              returns · {b.returned} returned
            </p>
            {!!b.returned && (
              <p>
                Refunds {dollars(b.refund)} · Additional costs {dollars(b.costs)} · Review returned units on
                their linked receipts.
              </p>
            )}
            <p className="text-muted-foreground">
              Receipt allocation · {b.counted} {unit} counted · {b.keep} shop + {b.sell} sale + {b.hold} hold
              + {b.scrap} scrap
            </p>
          </div>
        ))}
        <div className="space-y-3 md:hidden">
          {lots.map((l) => {
            const a = allocation(l);
            return (
              <article key={l.id} className="space-y-1 break-words border-t py-2 text-sm">
                <strong>
                  {l.container} · {l.tag} · {l.data.name || l.data.sku || 'Unknown'}
                </strong>
                <p>
                  Intake {l.bin} · {l.qty ?? '—'} {l.unit} · {variance(l)}
                </p>
                {Object.entries(l.positions).map(([b, n]) => (
                  <p key={b}>
                    Shop bin {b} · {n} {l.unit}
                  </p>
                ))}
                <p>
                  Keep {a.keep} · Sale {a.sell} ({l.sale_status}) · Hold {a.hold} · Scrap {a.scrap}
                </p>
                <p>
                  {l.decision?.reason || l.proposal?.reason || 'Review'} ·{' '}
                  {l.decision?.owner || l.proposal?.owner || 'Unassigned'}
                </p>
                <p>
                  {person(status, l.approved_by) || 'Awaiting approval'} · Label {l.label}
                </p>
              </article>
            );
          })}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {['Lot / bin', 'Stock', 'Keep', 'Sale', 'Hold', 'Scrap', 'Reason / next action'].map((t) => (
                  <th className="p-2" key={t}>
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lots.map((l) => {
                const a = allocation(l);
                return (
                  <tr className="border-t align-top" key={l.id}>
                    <td className="p-2">
                      {l.container} · {l.tag}
                      <br />
                      Intake {l.bin}
                      {Object.entries(l.positions).map(([b, n]) => (
                        <p key={b}>
                          Shop {b} × {n}
                        </p>
                      ))}
                    </td>
                    <td className="p-2">
                      {l.data.name || l.data.sku || 'Unknown'}
                      <br />
                      {l.qty ?? '—'} {l.unit} · {variance(l)}
                    </td>
                    <td className="p-2">{a.keep}</td>
                    <td className="p-2">
                      {a.sell}
                      <br />
                      {l.sale_status}
                    </td>
                    <td className="p-2">{a.hold}</td>
                    <td className="p-2">{a.scrap}</td>
                    <td className="p-2">
                      {l.decision?.reason || l.proposal?.reason || 'Review'} ·{' '}
                      {l.decision?.owner || l.proposal?.owner || 'Unassigned'}
                      <p>
                        {person(status, l.approved_by) || 'Awaiting approval'} · Label {l.label}
                      </p>
                      {l.proposal && (
                        <p>
                          Proposed only · shop {allocation(l, l.proposal).keep}, sale{' '}
                          {allocation(l, l.proposal).sell} {l.unit}
                        </p>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <section className={panel}>
        <h3 className="font-semibold">Container reconciliation</h3>
        {w.job.containers
          .filter((c) => !container || c === container)
          .map((c) => {
            const group = w.data.lots.filter((l) => l.container === c);
            const counts = new Map<string, number>();
            for (const l of group) {
              const v = variance(l).split(' ')[0];
              counts.set(v, (counts.get(v) ?? 0) + 1);
            }
            return (
              <p key={c}>
                {c} · {w.job.closed.includes(c) ? 'Closed' : 'Open'} · {group.length}{' '}
                {group.length === 1 ? 'lot' : 'lots'} ·{' '}
                {[...counts].map(([k, v]) => v + ' ' + k.toLowerCase()).join(' · ')}
              </p>
            );
          })}
      </section>
      <details className={panel}>
        <summary className="cursor-pointer">Recent receipt history · up to 250 changes</summary>
        {w.data.events
          .filter((e) => !container || (e.lot ? ids.has(e.lot) : e.source === container))
          .map((e, i) => (
            <p className="break-words border-t py-2 text-sm" key={i}>
              {formatDateTime(e.occurred)} · {w.data.lots.find((l) => l.id === e.lot)?.tag} {e.action} {e.qty}{' '}
              {e.bin} {e.reason} · {person(status, e.actor)}
            </p>
          ))}
      </details>
    </div>
  );
}
