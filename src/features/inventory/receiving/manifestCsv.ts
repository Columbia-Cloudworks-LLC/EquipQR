import Papa from 'papaparse';
// Preserve exact rows across sorting, then same-tag edits, then corrections
// in place. A newly inserted row must never take the next counter's ID.
export function reconcileIds(previous: string[][], next: string[][], ids: string[], tag: number) {
  const available = new Set(previous.map((_, i) => i));
  const output: string[] = Array(next.length).fill('');
  for (const key of [(r: string[]) => JSON.stringify(r), (r: string[]) => r[tag]?.trim().toUpperCase()]) {
    const byKey = new Map<string, number[]>();
    for (const i of available) {
      const k = key(previous[i]);
      if (!k) continue;
      const group = byKey.get(k) ?? [];
      group.push(i);
      byKey.set(k, group);
    }
    next.forEach((r, i) => {
      if (output[i]) return;
      const source = byKey.get(key(r))?.shift();
      if (source !== undefined) {
        output[i] = ids[source];
        available.delete(source);
      }
    });
  }
  const correction =
    available.size === 1 && output.filter((v) => !v).length === 1 ? [...available][0] : undefined;
  return output.map(
    (id, i) =>
      id ||
      (available.has(i) ? ids[i] : correction !== undefined ? ids[correction] : undefined) ||
      crypto.randomUUID()
  );
}

export function parseSheet(text: string) {
  const parsed = Papa.parse<string[]>(text.trim(), {
    skipEmptyLines: 'greedy',
    dynamicTyping: false,
    delimitersToGuess: [',', '\t', ';'],
  });
  const [headers = [], ...rows] = parsed.data;
  return { headers, rows, error: parsed.errors[0]?.message };
}
