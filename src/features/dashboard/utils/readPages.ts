/** The API caps a response at 1,000 rows. Callers supply a stable order ending in a unique key. */
export async function readPages<T>(query: {
  range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>;
}, rowId?: (row: T) => string): Promise<T[]> {
  const rows: T[] = [];
  const size = 1000;
  let restarted = false;
  for (;;) {
    // Overlap one row on mutable lists. A changed boundary means an offset
    // moved during the scan. Retry once instead of returning a partial total.
    const overlap = rowId && rows.length ? 1 : 0;
    const start = rows.length - overlap;
    const { data, error } = await query.range(start, start + size - 1);
    if (error) throw error;
    if (overlap && rowId && (!data?.length || rowId(data[0]) !== rowId(rows[rows.length - 1]))) {
      if (restarted) throw new Error('Dashboard data changed during refresh. Please retry.');
      rows.length = 0;
      restarted = true;
      continue;
    }
    if (!data?.length) break;
    rows.push(...data.slice(overlap));
    if (data.length < size) break;
  }
  return rows;
}
