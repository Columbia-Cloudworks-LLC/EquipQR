import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import type { Desk, Slip } from './contract';

export function StockHistory({ slip, desk }: { slip: Slip; desk: Desk }) {
  const { formatDateTime } = useFormatTimestamp();
  const corrections = slip.corrections;
  if (!corrections?.length) return null;
  return (
    <details className="rounded-md border bg-card p-3 text-sm">
      <summary className="cursor-pointer font-medium">Stock corrections · {corrections.length}</summary>
      <ol className="divide-y">
        {corrections.map((c, index) => (
          <li className="mt-2 space-y-1 break-words pt-2" key={c.at + index}>
            <p className="text-xs text-muted-foreground">{formatDateTime(c.at)}</p>
            <p>{c.reason}</p>
            {c.moves.map((m) => {
              const item = desk.items.find((i) => i.id === m.itemId);
              const rule = desk.settings.units.find((r) => r.itemId === m.itemId);
              return (
                <p key={m.lineId}>
                  {item?.sku || item?.name || 'Stock'} · {m.before} → {m.after} {rule?.countUnit}
                </p>
              );
            })}
          </li>
        ))}
      </ol>
    </details>
  );
}
