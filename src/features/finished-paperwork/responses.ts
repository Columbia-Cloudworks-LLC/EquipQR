import { z } from 'zod';

const text = z.string();
const amount = z.number().int();
const grant = z.object({
  userId: text,
  teamIds: z.array(text),
  createEquipment: z.boolean(),
  issueStock: z.boolean(),
  invoice: z.boolean(),
});
const unit = z.object({ itemId: text, unit: text, countUnit: text, factor: z.number(), priceCents: amount });
export const settingsSchema = z.object({
  enabled: z.boolean(),
  reviewer: text.default(''),
  laborCents: amount.optional(),
  travelCents: amount.optional(),
  mileageCents: amount.optional(),
  units: z.array(unit).default([]),
  grants: z.array(grant).default([]),
});

const line = z.object({
  id: text,
  kind: z.enum(['labor', 'travel', 'mileage', 'part', 'supply', 'fee']),
  description: text,
  quantity: z.number(),
  unit: text,
  priceCents: amount.nullable().default(null),
  priceSource: text,
  usage: z.enum(['stock', 'prior', 'outside', 'none', 'restock']),
  itemId: text.optional(),
  stockQuantity: amount.optional(),
  source: text.optional(),
  priorId: text.optional(),
  waived: z.boolean().optional(),
  costCents: amount.optional(),
  markupBps: amount.optional(),
});
const machine = z.object({ name: text, serial: text, manufacturer: text, model: text, location: text });
const paper = z.object({
  reference: text,
  customer: text,
  equipment: text,
  serial: text,
  serviceDate: text,
  author: text,
  notes: text,
  teamId: text.optional(),
  equipmentId: text.optional(),
  workOrderId: text.optional(),
  newEquipment: machine.optional(),
  performerId: text.optional(),
  meter: z.number().optional(),
  approximate: z.boolean().optional(),
  po: text.optional(),
  related: text.optional(),
  invoiceDate: text.optional(),
  dueDate: text.optional(),
  approvedCents: amount.optional(),
  ceilingCents: amount.optional(),
  disposition: z.enum(['invoice', 'internal', 'billed']),
  holds: z.array(text),
  reviewNote: text.optional(),
  lines: z.array(line),
});
const receipt = z.object({
  id: text,
  number: text,
  totalCents: amount,
  taxCents: amount,
  environment: text,
  realmId: text,
});
const movement = z.object({ itemId: text, before: amount, after: amount, lineId: text });
export const slipSchema = z.object({
  id: text,
  revision: amount,
  paper,
  state: z.enum(['draft', 'held', 'ready', 'internal', 'billed', 'pending', 'posted', 'check']),
  workOrderId: text.optional(),
  totalCents: amount.optional(),
  moves: z.array(movement).optional(),
  corrections: z.array(z.object({ reason: text, moves: z.array(movement), at: text })).optional(),
  invoice: receipt.optional(),
  owner: text.optional(),
  updatedAt: text.optional(),
});
export const reviewSchema = z.object({
  fingerprint: text,
  payer: text,
  company: text,
  environment: text,
  realmId: text,
  taxStatus: text,
  subtotalCents: amount,
});
const named = z.object({ id: text, name: text });
export const deskSchema = z.object({
  admin: z.boolean(),
  settings: settingsSchema,
  grant: grant.optional(),
  slips: z.array(slipSchema),
  teams: z.array(named.extend({ payer: text.optional(), customerName: text.optional() })),
  equipment: z.array(
    named.extend({
      serial: text.default(''),
      teamId: text,
      model: text.default(''),
      manufacturer: text.default(''),
      meter: z.number().optional(),
    }),
  ),
  items: z.array(named.extend({ sku: text, location: text, available: amount })),
  members: z.array(named),
  jobs: z.array(z.object({ id: text, equipmentId: text, title: text, serviceDate: text })).optional(),
  priorIssues: z
    .array(
      z.object({
        id: text,
        itemId: text,
        quantity: z.number(),
        source: text,
        reference: text,
        workOrderId: text.optional(),
      }),
    )
    .optional(),
});
