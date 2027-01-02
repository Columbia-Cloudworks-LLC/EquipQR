import { Truck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { legs, transportPath, tripStages, type LinkedTrips, type TripRow } from './model';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function TransportLink({ scope, id, guard, label, stage, trips, office = true }: {
  scope: 'trade' | 'rental' | 'equipment'; id: string; guard?: React.MouseEventHandler;
  trips?: LinkedTrips; label?: string; stage?: TripRow['stage'] | null; office?: boolean;
}) {
  if (!office && !stage) return null;
  const text = stage ? 'Transport · ' + tripStages[stage] : 'Delivery & transport';
  const style = 'my-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-4 text-sm font-medium';
  if (!office) return <p className={style}>{text}</p>;
  return <section aria-label="Linked transport" className="my-3 divide-y rounded-lg border bg-card text-sm">
    <Link to={transportPath + '?' + scope + '=' + encodeURIComponent(id)} onClick={guard}
      className="flex flex-wrap items-center justify-between gap-2 p-4 font-medium hover:bg-muted/50">
      <span className="flex items-center gap-2"><Truck className="size-4" />{text}</span>
      <span className="text-primary">{label ?? 'Trips and receipts'} →</span>
    </Link>
    {trips?.map(row => <Link key={row.id} to={transportPath + '?id=' + row.id} onClick={guard}
      className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 [overflow-wrap:anywhere] hover:bg-muted/50">
      <strong className="text-primary">{legs[row.leg]} · {tripStages[row.stage]} →</strong>
      {row.ticket && <span>{row.ticket}</span>}
      {row.cost && <span>Freight {money.format(Number(row.cost))}</span>}
      {row.charge && <span>Customer charge {money.format(Number(row.charge))}</span>}
      {row.review && <strong className="text-destructive">Review trip evidence</strong>}
    </Link>)}
  </section>;
}
