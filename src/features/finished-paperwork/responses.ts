import { approvalSchema } from '@/features/work-orders/commercial/approval';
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
const unit = z.object({
  itemId: text,
  unit: text,
  countUnit: text,
  factor: z.number(),
  aliases: z.array(text).optional(),
  priceCents: amount,
});
export const settingsSchema = z.object({
  enabled: z.boolean(),
  reviewer: text.default(''),
  laborCents: amount.optional(),
  travelCents: amount.optional(),
  mileageCents: amount.optional(),
  aliases: z.array(z.object({ name: text, teamId: text, evidence: text })).optional(),
  confirmations: z.array(z.object({ reference: text, note: text })).optional(),
  units: z.array(unit).default([]),
  grants: z.array(grant).default([]),
});

const line = z.object({
  id: text,
  kind: z.enum(['labor', 'travel', 'mileage', 'part', 'supply', 'fee', 'credit']),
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
  evidence: text.optional(),
  needsReview: z.boolean().optional(),
  priorRequired: z.boolean().optional(),
  includedPieces: text.optional(),
  base: z.enum(['labor', 'materials', 'subtotal']).optional(),
  percentBps: amount.optional(),
});
const machine = z.object({
  name: text,
  serial: text,
  manufacturer: text,
  model: text,
  location: text,
});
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
  performerName: text.optional(),
  meter: z.number().optional(),
  approximate: z.boolean().optional(),
  customerSummary: text.optional().catch(undefined),
  po: text.optional(),
  related: text.optional(),
  invoiceDate: text.optional(),
  dueDate: text.optional(),
  approvedCents: amount.optional(),
  ceilingIncludesTax: z.boolean().optional(),
  taxTreatment: z.enum(['taxable', 'exempt']).optional(),
  ceilingCents: amount.optional(),
  disposition: z.enum(['invoice', 'internal', 'billed']),
  holds: z.array(text),
  reviewNote: text.optional(),
  source: z.record(text, text).optional(),
  matchEvidence: text.optional(),
  newVisitReason: text.optional(),
  holdDetails: z.record(text, text).optional(),
  lines: z.array(line),
});
const receipt = z.object({
  hasTaxableLines: z.boolean().optional(),
  currentTotalCents: amount.optional(),
  currentTaxCents: amount.optional(),
  amountsCheckedAt: text.optional(),
  amountsChanged: z.boolean().optional(),
  syncIssue: z.boolean().optional(),
  payer: text.optional(),
  status: text.optional(),
  balanceCents: amount.optional(),
  lastCheck: text.optional(),
  lastChange: text.optional(),
  sentAt: text.optional(),
  paidAt: text.optional(),
  id: text,
  number: text,
  totalCents: amount,
  taxCents: amount,
  environment: text,
  realmId: text,
});
const movement = z.object({
  itemId: text,
  before: amount,
  after: amount,
  lineId: text,
});
export const slipSchema = z.object({
  approval: approvalSchema.nullish(),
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
  failure: text.optional(),
  updatedAt: text.optional(),
});
export const reviewSchema = z.object({
  fingerprint: text,
  payer: text,
  company: text,
  environment: text,
  realmId: text,
  taxStatus: text,
  customerMemo: text.min(1),
  descriptions: z.array(z.object({ id: text, description: text })),
  subtotalCents: amount,
  taxCents: amount.nullish(),
  totalCents: amount.nullish(),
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
  jobs: z
    .array(
      z.object({
        id: text,
        equipmentId: text,
        title: text,
        serviceDate: text,
        reference: text.optional(),
        description: text.optional(),
        status: text.optional(),
        billed: z.boolean().optional(),
        reserved: z.boolean().optional(),
        meter: z.number().optional(),
        totalCents: amount.optional(),
      }),
    )
    .optional(),
  sync: z
    .object({
      lastCheck: text.optional(),
      lastAttempt: text.optional(),
      issue: text.optional(),
    })
    .optional(),
  priorIssues: z
    .array(
      z.object({
        id: text,
        itemId: text,
        quantity: z.number(),
        source: text,
        reference: text,
        before: amount.optional(),
        after: amount.optional(),
        issuedAt: text.optional(),
        sourceVerified: z.boolean().optional(),
        eligible: z.boolean().optional(),
        workOrderId: text.optional(),
      }),
    )
    .optional(),
});
