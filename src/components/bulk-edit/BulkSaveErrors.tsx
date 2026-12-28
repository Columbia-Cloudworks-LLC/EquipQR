type Props = {
  failures?: { id: string; error: string }[];
  rows: { id: string; name: string }[];
};

export function BulkSaveErrors({ failures, rows }: Props) {
  if (!failures?.length) return null;
  const names = new Map(rows.map(row => [row.id, row.name]));
  return (
    <div role="alert" className="space-y-2 rounded-lg border border-destructive/40 p-4 text-sm">
      <h2 className="font-semibold">These changes still need attention</h2>
      <ul className="max-h-40 list-disc overflow-y-auto pl-5">
        {failures.map(({ id, error }) => (
          <li key={id} className="wrap-anywhere">
            <strong>{names.get(id) || 'Unavailable record'}</strong> — {error}
          </li>
        ))}
      </ul>
    </div>
  );
}
