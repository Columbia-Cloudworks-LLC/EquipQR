import type { AlternatePartResult } from '@/features/inventory/types/inventory';

export function groupAlternatePartsByGroupId(
  alternates: AlternatePartResult[]
): Array<[string, AlternatePartResult[]]> {
  const groups = new Map<string, AlternatePartResult[]>();
  for (const alt of alternates) {
    const key = alt.group_id || (alt.is_matching_input ? 'direct' : 'partial');
    const existing = groups.get(key) ?? [];
    existing.push(alt);
    groups.set(key, existing);
  }
  const rank = ([key, parts]: [string, AlternatePartResult[]]) =>
    key === 'direct' ? 0 : parts.some((p) => p.is_matching_input) ? 1 : 2;
  return Array.from(groups.entries()).sort((a, b) => rank(a) - rank(b));
}
