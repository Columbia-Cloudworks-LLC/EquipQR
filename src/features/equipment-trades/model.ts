import { z } from 'zod';
import { financeRows } from '@/features/financing/model';
import { linkedTrips } from '@/features/transport/model';

export const path = '/dashboard/acquisitions';
export const stages = {
  draft: 'Incoming', stock: 'In stock', selling: 'Sale in review', sold: 'Sold', released: 'Released', cancelled: 'Cancelled',
};
export const activity: Record<string, string> = {
  create: 'Purchase started', save: 'Changes saved', receive: 'Received into stock', offer: 'Sale started',
  close: 'Ownership transferred', stop_sale: 'Sale cancelled', correct: 'Updated verified evidence',
  cancel: 'Purchase cancelled', released: 'Service Passport released', paused: 'Release paused for review',
};
const fields = z.record(z.string(), z.string());
const stage = z.enum(['draft', 'stock', 'selling', 'sold', 'released', 'cancelled']);
const machine = z.object({
  name: z.string(), serial: z.string(), make: z.string(), model: z.string(), location: z.string(),
  kind: z.string().optional(), use: z.string().optional(), owner: z.string().nullish(), hours: z.number().nullish(),
});
const totals = z.object({
  landed: z.number(), work: z.number(), invested: z.number(), due: z.number(), margin: z.number(),
});
const summary = z.object({
  id: z.string(), revision: z.number(), stage, equipment: z.string().nullable(), existing: z.boolean(),
  name: z.string(), serial: z.string().nullable(), seller: z.string().nullable(), buyer: z.string().nullable(),
  day: z.string().nullable(), soldOn: z.string().nullable(), updated: z.string(), totals, payoffDue: z.string().nullable(),
});
export const tradeList = z.array(summary);
export const tradeDetail = summary.extend({
  financing: financeRows.optional(),
  trips: linkedTrips,
  intake: fields, sale: fields, costs: z.array(fields), proofs: fields,
  machine: machine.nullable(), holds: z.array(z.string()), scheduled: z.string().nullable(), openJobs: z.number(),
  requirements: z.array(z.object({
    slot: z.string(), label: z.string(), side: z.enum(['acquisition', 'sale']), kinds: z.array(z.string()),
    options: z.array(z.object({
      id: z.string(), document: z.string(), caption: z.string(), pinned: z.boolean(), valid: z.boolean(),
    })),
  })),
  history: z.array(z.object({
    action: z.string(), actor: z.string(), at: z.string(), reason: z.string().nullable(), revision: z.number(),
  })),
  jobs: z.array(z.object({ id: z.string(), name: z.string() })),
});
export const opened = z.union([tradeDetail, z.object({ start: machine })]);
export type FileRecord = z.infer<typeof tradeDetail>;
export type Catalog = z.infer<typeof tradeList>;
export type Machine = z.infer<typeof machine>;
export type Fields = Record<string, string>;
export type Draft = { intake: Fields; sale: Fields; costs: Fields[]; proofs: Fields };
export type Action = 'receive' | 'offer' | 'close' | 'cancel' | 'stop_sale' | 'correct';
export type Operation = Action | 'create' | 'save';

export function startDraft(file?: FileRecord, start?: Machine): Draft {
  if (file) {
    const sale = { ...file.sale };
    // The database snapshots the current classification when the sale is saved.
    delete sale.use;
    return { intake: file.intake, sale, costs: file.costs, proofs: file.proofs };
  }
  return {
    intake: start ? { name: start.name, serial: start.serial, make: start.make, model: start.model,
      location: start.location, kind: start.kind ?? '', use: start.use ?? '' } : {},
    sale: {}, costs: [], proofs: {},
  };
}

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const usd = (cents: number) => currency.format(cents / 100);
export const decimal = '[0-9]{1,9}([.][0-9]{1,2})?';

function cents(value?: string) {
  if (!value) return 0;
  if (!new RegExp('^' + decimal + '$').test(value)) return NaN;
  const [dollars, rest = ''] = value.split('.');
  return Number(dollars) * 100 + Number(rest.padEnd(2, '0'));
}

export function calculate({ intake, sale, costs }: Draft) {
  const landed = ['price', 'premium', 'freight', 'fees', 'tax'].reduce((n, key) => n + cents(intake[key]), 0);
  const work = costs.reduce((n, line) => n + cents(line.amount), 0);
  return { landed, work, invested: landed + work, margin: cents(sale.price) - landed - work,
    due: cents(sale.price) - cents(sale.trade) + cents(sale.tax) + cents(sale.surcharge) };
}

export function canSell(machine?: Machine | null) {
  return machine?.owner === 'shop' && (machine.use === 'resale_inventory' || machine.use === 'rental_and_resale');
}
