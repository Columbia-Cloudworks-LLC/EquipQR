import { z } from 'zod';

export const transportPath = '/dashboard/transport';
export const legs = {
  purchase: 'Purchase pickup', sale: 'Buyer delivery', delivery: 'Rental delivery',
  pickup: 'Rental pickup', move: 'Shop move',
};
export const tripStages = {
  planned: 'Planned', moving: 'In transit', arrived: 'Receipt review', closed: 'Closed', cancelled: 'Cancelled',
};
export const methods = { shop: 'Shop truck', carrier: 'Hired carrier', customer: 'Customer haul' };
export const billing = { none: 'No charge', shop: 'Shop pays', direct: 'Customer pays hauler directly', rebill: 'Shop bills customer' };
export const eventNames = {
  create: 'Trip booked', save: 'Changes saved', depart: 'Load released', report: 'Exception reported',
  arrive: 'Arrival recorded', close: 'Receipt reviewed', cancel: 'Booking cancelled', rental_event: 'Rental desk update',
};

const leg = z.enum(['purchase', 'sale', 'delivery', 'pickup', 'move']);
const stage = z.enum(['planned', 'moving', 'arrived', 'closed', 'cancelled']);
const optional = z.string().nullable();
const manifest = z.object({
  name: z.string(), serial: optional, kind: optional, party: optional, reference: optional.optional(),
  kit: optional.optional(), site: optional,
  make: optional.optional(), model: optional.optional(), use: optional.optional(),
});
export const sourcesSchema = z.array(z.object({
  source: z.string(), leg, revision: z.number(), manifest, unit: optional,
}));
const trip = z.object({
  id: z.string(), revision: z.number(), source: z.string(), equipment: optional, leg, stage, manifest,
  method: optional, driver: optional, origin: optional, destination: optional, ticket: optional, start: optional, due: optional,
  departed: optional, arrived: optional, closed: optional, exception: z.boolean(), updated: z.string(),
  billing: optional, cost: optional, charge: optional,
});
export const boardSchema = z.array(trip);
export const linkedTrips = z.array(trip.pick({
  id: true, leg: true, stage: true, ticket: true, cost: true, charge: true,
}).extend({ review: z.boolean() })).optional();
export type LinkedTrips = z.infer<typeof linkedTrips>;
export const holdSchema = z.object({ stage: stage.nullable() });
const fields = z.record(z.string(), z.string());
export const transportDetail = trip.extend({
  sourceRevision: z.number(), plan: fields, receipt: fields, proofs: fields, holds: z.array(z.string()), warnings: z.array(z.string()),
  requirements: z.array(z.object({ kind: z.string(), incoming: z.boolean(), required: z.boolean(),
    options: z.array(z.object({ id: z.string(), document: z.string(), title: z.string(), version: z.number(), valid: z.boolean(),
      pinned: z.boolean(), expires: optional, review: optional })),
  })),
  events: z.array(z.object({ action: z.string(), at: z.string(), actor: z.string(), revision: z.number(), note: optional })),
});
export type Trip = z.infer<typeof transportDetail>;
export type TripRow = z.infer<typeof trip>;
export type TripEdits = Pick<Trip, 'plan' | 'receipt' | 'proofs'>;
export type ChangeField = (group: keyof TripEdits, key: string, value: string) => void;
export type TripAction = Exclude<keyof typeof eventNames, 'create' | 'rental_event' | 'save'>;
export type Filter = { trade?: string; rental?: string; equipment?: string };

export function sourceUrl(leg: Trip['leg'], source: string) {
  if (leg === 'move') return '/dashboard/equipment/' + source;
  return '/dashboard/' + (leg === 'purchase' || leg === 'sale' ? 'acquisitions' : 'rentals') + '?id=' + source;
}

export function tripMatches(row: TripRow, filter: string, now: number) {
  if (filter === 'active') return row.stage !== 'closed' && row.stage !== 'cancelled';
  if (filter === 'late') {
    const expected = row.stage === 'planned' ? row.start : row.stage === 'moving' ? row.due : null;
    return !!expected && Date.parse(expected) < now;
  }
  if (filter === 'issues') return row.exception && row.stage !== 'closed';
  return row.stage === filter || filter === 'all';
}

export function tripChange(prev: TripEdits, group: keyof TripEdits, key: string, value: string): TripEdits {
  const next = { ...prev, [group]: { ...prev[group], [key]: value } };
  if (group === 'plan' && key !== 'checked') delete next.plan.checked;
  if (group === 'receipt' && key !== 'reviewed') delete next.receipt.reviewed;
  const drop = (kind: string) => { next.proofs = { ...next.proofs }; delete next.proofs[kind]; };
  if (['carrier', 'authority', 'method'].includes(key)) drop('carrier_cover');
  if (key === 'method' && value !== 'carrier') { delete next.plan.carrier; delete next.plan.authority; }
  if (key === 'permit' && value !== 'required') drop('haul_permit');
  if (key === 'gate' && value !== 'yes') drop('gate_pass');
  if (key === 'ack' && value !== 'signed') drop('delivery_receipt');
  return next;
}

export function localInput(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function compareKit(expected: string, received: string) {
  const ids = (text: string) => new Set(text.split(/[,\n]/).map(item => item.toUpperCase().trim()).filter(Boolean));
  const sent = ids(expected);
  const back = ids(received);
  return { missing: [...sent].filter(id => !back.has(id)), extra: [...back].filter(id => !sent.has(id)) };
}
