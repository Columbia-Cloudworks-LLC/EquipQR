import { Button } from '@/components/ui/button';
import type { Work } from './model';
import { panel, row } from './Controls';
import { conflictingLot } from './claims';

const stages = [
  ['Set up', 'Name the containers and register bins. You can count yourself or assign counters.'],
  ['Count', 'Import a manifest, use the grid or start a device for loose stock.'],
  ['Resolve exceptions', 'Check matches and shortages. Inspect stock and approve lots.'],
  ['Put away', 'Print destination labels. Scan the bin, then each sticker.'],
  ['Sign off', 'Sync and finish devices. Close each container and export the report.'],
];

export function ReceiptGuide({
  w,
  currentStep,
  manager,
  goto,
}: {
  w?: Work;
  currentStep?: string;
  manager: boolean;
  goto: (s: string, id?: string) => void;
}) {
  const lots = w?.data.lots ?? [];
  const needsReview = new Set(
    lots.filter((l) => l.qty != null && (!l.approved_at || (manager && w && conflictingLot(w.data, l.data, l))))
  );
  const complete = w && w.job.containers.every((c) => w.job.closed.includes(c));
  const handoff = !!w?.data.otherPending && w.manifestPending === w.data.otherPending;
  const next =
    !w || !manager
      ? 'Count'
      : complete
        ? 'Report'
        : !w.data.bins.length
          ? 'Setup'
          : w.manifestPending
            ? handoff
              ? 'Setup'
              : 'Manifest'
            : !lots.length || lots.some((l) => l.qty == null)
              ? 'Count'
              : needsReview.size > 0
                ? 'Decisions'
                : lots.some((l) => l.label !== 'verified')
                  ? 'Labels'
                  : w.data.devices.length
                    ? 'Count'
                    : 'Setup';
  return (
    <section className={panel} aria-label="Receipt progress">
      {!w && (
        <details className="space-y-3">
          <summary className="cursor-pointer py-2 font-semibold">Receiving guide · 5 steps</summary>
          <ol className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-5">
            {stages.map(([title, text], index) => (
              <li key={title}>
                <strong className="block">
                  {index + 1}. {title}
                </strong>
                {text}
              </li>
            ))}
          </ol>
          <p className="text-sm">
            Pause and resume the same receipt. Stock stays on hold until approval and label verification. Only
            an owner or administrator can approve sales.
          </p>
        </details>
      )}
      {w && (
        <div className={row + ' justify-between'}>
          <div className="grid gap-1 text-sm">
            {!!w.manifestPending && (
              <strong>
                {w.manifestPending} unposted manifest rows · {w.data.otherPending ?? 0} from other counters
              </strong>
            )}
            {w.data.sheets
              ?.filter((s) => s.remaining && s.actor !== w.user)
              .map((s) => (
                <span key={s.revision}>
                  {s.name} · {s.remaining} unposted · {sources(s.rows)}
                </span>
              ))}
            {w.manifestSaving && <span>Manifest waiting to sync</span>}
            {w.job.containers.map((code) => {
              const group = lots.filter((l) => l.container === code);
              return (
                <p key={code}>
                  <strong>{code}</strong> ·{' '}
                  {w.job.closed.includes(code)
                    ? 'Closed'
                    : [
                        group.length + (group.length === 1 ? ' lot' : ' lots'),
                        group.filter((l) => l.qty == null).length + ' to count',
                        group.filter((l) => needsReview.has(l)).length + ' to review',
                        group.filter((l) => l.label !== 'verified').length + ' to label',
                      ].join(' · ')}
                </p>
              );
            })}
          </div>
          <div className={row}>
            {(next !== currentStep || (next === 'Count' && lots.some((l) => l.qty == null))) && (
              <Button
                disabled={w.busy}
                onClick={() => goto(next, next === 'Count' ? lots.find((l) => l.qty == null)?.id : undefined)}
              >
                Next · {handoff ? 'Counter handoff' : next === 'Setup' && lots.length ? 'Sign off' : next}
              </Button>
            )}
            {manager && !complete && currentStep !== 'Manifest' && next !== 'Manifest' && (
              <Button disabled={w.busy} variant="outline" onClick={() => goto('Manifest')}>
                Scan, grid or CSV
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
export function sources(rows: { state: string; source: string }[]) {
  return (
    [
      ...new Set(
        rows
          .filter((r) => r.state === 'failed' || r.state === 'pending')
          .map((r) => r.source)
          .filter(Boolean)
      ),
    ].join(' / ') || 'Check source'
  );
}
