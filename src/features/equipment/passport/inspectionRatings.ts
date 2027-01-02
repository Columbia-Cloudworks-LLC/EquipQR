export const ratings: Record<string, string> = {
  '1': 'OK', '2': 'Adjusted', '3': 'Recommend repairs', '4': 'Requires immediate repairs',
  '5': 'Unsafe condition present', '6': 'Not applicable',
};

export function inspectionSummary(counts: Partial<Record<string, number>>) {
  return Object.entries(ratings).filter(([code]) => counts[code])
    .map(([code, label]) => label + ' (' + counts[code] + ')').join(' · ');
}
