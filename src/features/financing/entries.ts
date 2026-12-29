export const actionTitles = {
  terms: 'Review terms', attach: 'Link evidence', payment: 'Record payment', quote: 'Record payoff letter',
  settle: 'Record payoff', release: 'Record release', replace: 'Correct evidence', reverse: 'Reverse payment', void: 'Void record',
};
export function strings(form: HTMLFormElement) {
  const values: Record<string, string> = {};
  new FormData(form).forEach((value, key) => {
    if (typeof value === 'string' && value.trim()) values[key] = value.trim();
  });
  return values;
}
