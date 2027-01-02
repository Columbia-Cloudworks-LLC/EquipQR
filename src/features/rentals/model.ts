import { z } from 'zod';
import { financeRows } from '@/features/financing/model';
import { linkedTrips } from '@/features/transport/model';

export const path = '/dashboard/rentals';
export const stages = {
  draft: 'Reserved', out: 'On rent', called: 'Awaiting pickup', picked: 'In transit',
  returned: 'Turnaround', closed: 'Closed', cancelled: 'Cancelled',
};
const stage = z.enum(['draft', 'out', 'called', 'picked', 'returned', 'closed', 'cancelled']);
const optional = z.string().nullable();
const values = z.record(z.string(), z.string());
export const statusSchema = z.object({
  stage: stage.nullable(), id: optional.optional(), eligible: z.boolean().optional(), count: z.number().optional(),
});
export const unitsSchema = z.array(z.object({ id: z.string(), name: z.string(), serial: optional, use: z.string() }));
const summary = z.object({
  depositHold: z.boolean().optional(), rerentalHold: z.boolean().optional(),
  id: z.string(), equipment: z.string(), revision: z.number(), stage,
  machine: z.object({ name: z.string(), serial: z.string().optional(), make: z.string().optional(),
    model: z.string().optional(), kind: z.string(), use: z.string(), trade: optional, financed: z.boolean() }),
  renter: optional, due: optional, reference: optional, out: optional, off: optional, pickup: optional, returned: optional,
  closed: optional, confirmation: optional, rent: optional, job: optional, updated: z.string(),
});
export const registerSchema = z.array(summary);
const proof = z.object({
  id: z.string(), document: z.string(), title: z.string(), version: z.number(), bytes: z.number(),
  contentType: z.string(), valid: z.boolean(), pinned: z.boolean(), expires: optional, review: optional,
});
export const rentalSchema = summary.extend({
  financing: financeRows.optional(),
  trips: linkedTrips,
  terms: values, outbound: values, inbound: values, settlement: values, proofs: values,
  holds: z.array(z.string()), warnings: z.array(z.string()), jobStatus: optional, currentHours: z.number().nullable(),
  delta: z.object({ hours: z.number().nullable(), over: z.number().nullable(), fuel: z.number().nullable(),
    missing: z.array(z.string()), unexpected: z.array(z.string()) }),
  requirements: z.array(z.object({ slot: z.string(), label: z.string(), kind: z.string(),
    incoming: z.boolean(), needed: z.boolean(), options: z.array(proof) })),
  history: z.array(z.object({ action: z.string(), at: z.string(), actor: z.string(), revision: z.number(), note: optional })),
});

export type Status = z.infer<typeof statusSchema>;
export type Rental = z.infer<typeof rentalSchema>;
export type Row = z.infer<typeof summary>;
export type Proof = z.infer<typeof proof>;
export type Requirement = Rental['requirements'][number];
export type Sheets = Pick<Rental, 'terms' | 'outbound' | 'inbound' | 'settlement' | 'proofs'>;
export type Edit = (sheet: keyof Sheets, field: string, value: string) => void;

export function update(sheets: Sheets, group: keyof Sheets, key: string, value: string): Sheets {
  const fields = { ...sheets[group], [key]: value };
  const proofs = { ...sheets.proofs };
  if (group === 'proofs') return { ...sheets, proofs: fields };
  if (group === 'terms' && (key === 'customer' || key === 'coverage')) {
    delete proofs.protection;
    if (key === 'customer') delete proofs.liability;
    if (key === 'coverage') delete fields.waiverFee;
    delete fields.checked;
  }
  if (key === 'meter' && value !== 'working') delete fields.hours;
  if (key === 'ack' && value !== 'signed') delete proofs.receipt;
  return { ...sheets, proofs, [group]: fields };
}

export function matches(row: Row, group: string, today: string) {
  if (group === 'active') return row.stage !== 'cancelled' && row.stage !== 'closed';
  if (group === 'overdue') return row.stage === 'out' && !!row.due && row.due < today;
  return group === 'all' || row.stage === group;
}

export const rentalActions = {
  dispute: 'Dispute opened', clear_deposit: 'Deposit hold cleared', clear_rerental: 'Re-rental hold cleared',
  create: 'Rental reserved', save: 'Changes saved', dispatch: 'Dispatched', cancel: 'Reservation cancelled',
  call: 'Called off', pickup: 'Picked up', return: 'Returned to yard', repair: 'Work order created', close: 'Turnaround complete',
};
export type Action = Exclude<keyof typeof rentalActions, 'create' | 'save'>;
export function allowed(file: Pick<Rental, 'stage' | 'job' | 'inbound' | 'trips' | 'depositHold' | 'rerentalHold'>): Action[] {
  const pickupBooked = file.trips?.some(t => t.leg === 'pickup' && t.stage === 'planned');
  switch (file.stage) {
    case 'draft': return ['dispatch', 'cancel'];
    case 'out': return pickupBooked ? ['call', 'return'] : ['call', 'pickup', 'return'];
    case 'called': return pickupBooked ? ['return'] : ['pickup', 'return'];
    case 'picked': return ['return'];
    case 'returned': {
      const actions: Action[] = [];
      if (!file.job && file.inbound.damage === 'yes') actions.push('repair');
      if (!file.depositHold && !file.rerentalHold) actions.push('dispute');
      if (file.depositHold) actions.push('clear_deposit');
      if (file.rerentalHold) actions.push('clear_rerental');
      return [...actions, 'close'];
    }
    default: return [];
  }
}
