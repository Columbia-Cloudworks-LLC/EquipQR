/** Stable sort key. Preserve the server order among equally relevant results. */
export function searchMatchRank(term: string, ...fields: (string | null | undefined)[]) {
  const needle = term.trim().toLowerCase();
  if (!needle || needle.includes('*')) return 0;
  let rank = 3;
  for (const field of fields) {
    const text = field?.toLowerCase();
    if (!text) continue;
    if (text === needle) return 0;
    if (text.startsWith(needle)) rank = 1;
    else if (rank > 2 && text.split(/\s+|[·/]/).some(word => word.startsWith(needle))) rank = 2;
  }
  return rank;
}
