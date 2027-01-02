const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
});

export function formatWorkOrderCostCurrency(cents: number): string {
  return currencyFormatter.format(cents / 100);
}

/** Keyboard decimal separators are locale-dependent. Never round an unfinished edit. */
export function parseCostDecimal(value: string): number | null {
  const raw = value.trim().replace(',', '.');
  if (!/^(?:[0-9]+(?:[.][0-9]{0,2})?|[.][0-9]{1,2})$/.test(raw)) return null;
  const amount = Number(raw);
  return Number.isSafeInteger(Math.round(amount * 100)) ? amount : null;
}

export function calculateWorkOrderCostsSubtotal(
  costs: Array<{ total_price_cents: number }>,
): number {
  return costs.reduce((sum, cost) => sum + cost.total_price_cents, 0);
}
