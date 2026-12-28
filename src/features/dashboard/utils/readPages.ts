/** The API caps a response at 1,000 rows. Callers supply a stable order ending in a unique key. */
export async function readPages<T>(query: {
  range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>;
}): Promise<T[]> {
  const rows: T[] = [];
  const size = 1000;
  for (;;) {
    const { data, error } = await query.range(rows.length, rows.length + size - 1);
    if (error) throw error;
    if (!data?.length) break;
    rows.push(...data);
    if (data.length < size) break;
  }
  return rows;
}
