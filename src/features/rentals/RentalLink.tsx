import { useRentalStatus } from './useRentalStatus';
import { Link } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { path, stages, type Status } from './model';

export function RentalNotice({ data, equipment, onClick }: {
  data?: Status; equipment: string; onClick?: React.MouseEventHandler;
}) {
  if (!data || (!data.stage && !data.eligible && !data.count)) return null;
  const label = data.stage ? stages[data.stage] + ' · Hold for rental' : 'Rentals & returns';
  const style = 'my-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-4 text-sm font-medium';
  if (!data.id && !data.count && !data.eligible) return <p className={style}>{label}</p>;
  return <Link className={style + ' hover:bg-muted/50'} onClick={onClick}
    to={path + (data.id ? '?id=' + data.id : '?equipment=' + equipment)}>
    <span className="inline-flex items-center gap-2"><KeyRound className="size-4" />{label}</span>
    <span className="text-primary">{data.id ? 'Open rental' : data.count ? 'Rental history' : 'Review availability'} →</span>
  </Link>;
}

export function RentalLink({ org, equipment, onClick }: {
  org: string; equipment: string; onClick?: React.MouseEventHandler;
}) {
  const data = useRentalStatus(org, equipment);
  return <RentalNotice data={data} equipment={equipment} onClick={onClick} />;
}
