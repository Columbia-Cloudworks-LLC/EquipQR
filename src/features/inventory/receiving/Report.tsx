import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { ownerCsv } from './ownerCsv';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { downloadCsv, filenameWithDate } from '@/utils/exportUtils';
import { allocation, dollars, summarize, variance, type Work } from './model';
import { Field, grid, panel, row } from './Controls';

export function Report({ w }: { w: Work }) {
  const { formatDateTime } = useFormatTimestamp();
  const [container, setContainer] = useState('');
  const lots = w.data.lots.filter((l) => !container || l.container === container);
  const s = summarize(lots);
  const date = new Date().toISOString().slice(0, 10);
  return (
    <div className="space-y-4">
      <header className={row + ' justify-between'}>
        <div>
          <h2 className="text-xl font-semibold">{w.job.title} · Owner report</h2>
          <p className="text-sm">
            {date} UTC · {lots.length} {lots.length === 1 ? 'lot' : 'lots'} · {s.open} awaiting approval
          </p>
        </div>
        <Field
          label="Container · blank for all"
          value={container}
          options={['', ...w.job.containers]}
          onChange={setContainer}
        />
        <Button
          onClick={() =>
            downloadCsv(ownerCsv(w.job.title, lots, date), filenameWithDate('receipt-decisions', 'csv'))
          }
          disabled={!lots.length}
        >
          Download owner CSV
        </Button>
      </header>
      {(s.open > 0 || w.data.devices.length > 0 || !w.online) && (
        <p className="rounded-md border border-amber-500 p-3">
          Preliminary · unapproved counted stock appears on hold. Finish all device syncs and review
          exceptions before release.
        </p>
      )}
      <div className={grid}>
        <div className={panel}>
          Avoided purchases<h3 className="text-xl font-bold">{dollars(s.avoided)}</h3>
          <p>
            {s.unknownCost} shop {s.unknownCost === 1 ? 'lot' : 'lots'} missing a replacement price
          </p>
        </div>
        <div className={panel}>
          Projected net · unsold<h3 className="text-xl font-bold">{dollars(s.net)}</h3>
          <p>Excludes cancellations and returns</p>
        </div>
        <div className={panel}>
          Actual net · sold<h3 className="text-xl font-bold">{dollars(s.actual)}</h3>
          <p>Reported proceeds after selling costs</p>
        </div>
      </div>
      <div className={panel}>
        {[...s.balances].map(([unit, b]) => (
          <p className="font-medium" key={unit}>
            {b.counted} {unit} counted · {b.keep} shop + {b.sell} sale + {b.hold} hold + {b.scrap} scrap
          </p>
        ))}
        <div className="overflow-x-auto">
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
                      {l.bin}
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
        {w.job.containers.map((c) => {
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
        {w.data.events.map((e, i) => (
          <p className="break-words border-t py-2 text-sm" key={i}>
            {formatDateTime(e.occurred)} · {w.data.lots.find((l) => l.id === e.lot)?.tag} {e.action} {e.qty}{' '}
            {e.bin} {e.reason} · {e.actor}
          </p>
        ))}
      </details>
    </div>
  );
}
