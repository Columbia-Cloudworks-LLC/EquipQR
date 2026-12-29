import { Link } from 'react-router-dom';
import { Landmark } from 'lucide-react';
import { dollars, financePath, financeStages, type FinanceRow } from './model';

export function FinanceLink({ equipment, rows, guard }: {
  equipment: string; rows?: FinanceRow[]; guard?: React.MouseEventHandler;
}) {
  return <section aria-label="Financing and liens" className="my-3 divide-y rounded-lg border bg-card text-sm">
    <Link className="flex flex-wrap items-center justify-between gap-2 p-4 font-medium hover:bg-muted/50"
      to={financePath + '?equipment=' + equipment} onClick={guard}>
      <span className="flex items-center gap-2"><Landmark className="size-4" />Financing &amp; liens</span>
      <span className="text-primary">Lenders and releases →</span>
    </Link>
    {rows?.map(row => <Link key={row.id} to={financePath + '?id=' + row.id} onClick={guard}
      className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 [overflow-wrap:anywhere] hover:bg-muted/50">
      <strong>{row.lender} · {financeStages[row.stage]}</strong>
      {row.kind !== 'lien' && <span>Balance {dollars(row.balance)}</span>}
      {row.alerts.length > 0 && <span className="font-medium text-destructive">{row.alerts[0]}</span>}
      <span className="text-primary">Review →</span>
    </Link>)}
  </section>;
}
