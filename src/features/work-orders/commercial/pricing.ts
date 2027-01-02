import { z } from 'zod';
import { parseCostDecimal } from '../utils/workOrderCostFormatters';

export { formatWorkOrderCostCurrency as money } from '../utils/workOrderCostFormatters';

export const tierSchema = z.object({ from: z.number().int().nonnegative(), bps: z.number().int().min(0).max(100000) });
export type Tier = z.infer<typeof tierSchema>;
export type PriceDraft = { cost: string; markup: string };

export function hundredths(value: string) {
  const parsed = parseCostDecimal(value);
  return parsed === null ? -1 : Math.round(parsed * 100);
}

// Integer cents and basis points. The lower edge of every bracket is inclusive.
export function sellingPrice(cost: number, tiers: Tier[]) {
  const tier = tiers.reduce<Tier | undefined>((best, next) => next.from <= cost ? next : best, undefined);
  const bps = tier?.bps ?? 0;
  return { cents: cost + Math.round(cost * bps / 10000), bps };
}

export function parseTiers(rows: PriceDraft[]): Tier[] | null {
  const tiers = rows.map(row => ({ from: hundredths(row.cost), bps: hundredths(row.markup) }));
  if (tiers.length > 12 || tiers.some(({ from, bps }, i) =>
    from > 99999999 || (i === 0 ? from !== 0 : from <= tiers[i - 1].from) || bps < 0 || bps > 100000)) return null;
  return tiers;
}

export type LineDraft = { sourceId?: string; description: string; quantity: string; price: string };

export function quoteLine(row: LineDraft) {
  const description = row.description.trim();
  const units = hundredths(row.quantity);
  const cents = hundredths(row.price);
  if (!description || description.length > 300 || units < 1 || units > 9999999 || cents < 0 || cents > 99999999) return null;
  return { description, quantity: units / 100, cents, ...(row.sourceId ? { sourceId: row.sourceId } : {}) };
}

export function lineTotal(line: { cents: number; quantity: number }) {
  return Math.round(Math.round(line.quantity * 100) * line.cents / 100);
}

export function calendarDate(now: Date) {
  return [String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}
