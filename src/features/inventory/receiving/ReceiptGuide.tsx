import { Button } from '@/components/ui/button';
import type { Work } from './model';
import { panel, row } from './Controls';

const stages = [
  ['Set up', 'Name the containers, register bins and assign counters.'],
  ['Count', 'Import a manifest, use the grid or start a device for loose stock.'],
  ['Resolve exceptions', 'Check matches and shortages. Inspect stock and approve lots.'],
  ['Put away', 'Print destination labels. Scan the bin, then each sticker.'],
  ['Sign off', 'Sync and finish devices. Close each container and export the report.'],
];

export function ReceiptGuide({
  w,
  manager,
  goto,
}: {
  w?: Work;
  manager: boolean;
  goto: (s: string, id?: string) => void;
}) {
  const lots = w?.data.lots ?? [];
  const complete = w && w.job.containers.every((c) => w.job.closed.includes(c));
  const next =
    !w || !manager
      ? 'Count'
      : complete
        ? 'Report'
        : !w.data.bins.length
          ? 'Setup'
          : w.manifestPending
            ? 'Manifest'
            : !lots.length || lots.some((l) => l.qty == null)
              ? 'Count'
              : lots.some((l) => !l.approved_at)
                ? 'Decisions'
                : lots.some((l) => l.label !== 'verified')
                  ? 'Labels'
                  : w.data.devices.length
                    ? 'Count'
                    : 'Setup';
  return (
    <section className={panel} aria-label="Receipt progress">
      {!w && (
        <>
          <h2 className="font-semibold">From unloading to sign-off</h2>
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
        </>
      )}
      {w && (
        <div className={row + ' justify-between'}>
          <div className="grid gap-1 text-sm">
            {!!w.manifestPending && (
              <strong>
                {w.manifestPending} unposted manifest rows · {w.data.otherPending ?? 0} from other counters
              </strong>
            )}
            {w.manifestSaving && <span>Manifest waiting to sync</span>}
            {w.job.containers.map((code) => {
              const group = lots.filter((l) => l.container === code);
              return (
                <p key={code}>
                  <strong>{code}</strong> ·{' '}
                  {w.job.closed.includes(code)
                    ? 'Closed'
                    : [
                        group.length + ' lots',
                        group.filter((l) => l.qty == null).length + ' to count',
                        group.filter((l) => l.qty != null && !l.approved_at).length + ' to review',
                        group.filter((l) => l.label !== 'verified').length + ' to label',
                      ].join(' · ')}
                </p>
              );
            })}
          </div>
          <div className={row}>
            <Button
              disabled={w.busy}
              onClick={() => goto(next, next === 'Count' ? lots.find((l) => l.qty == null)?.id : undefined)}
            >
              Next · {next === 'Setup' && lots.length ? 'Sign off' : next}
            </Button>
            {manager && !complete && (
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
