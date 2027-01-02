import type { Approval } from '@/features/work-orders/commercial/approval';

// JSON contract shared by the desk, the authenticated RPC and QuickBooks.
export type ChargeKind = 'labor' | 'travel' | 'mileage' | 'part' | 'supply' | 'fee' | 'credit';
export type Use = 'stock' | 'prior' | 'outside' | 'none' | 'restock';
export interface PaperLine {
  id: string;
  kind: ChargeKind;
  description: string;
  quantity: number; // minutes for labor/travel, stock units as written for materials
  unit: string;
  priceCents: number | null; // per hour for labor/travel, otherwise per unit
  priceSource: string;
  usage: Use;
  itemId?: string;
  stockQuantity?: number; // integer in approved count units
  source?: string;
  priorId?: string;
  waived?: boolean;
  costCents?: number;
  markupBps?: number;
  evidence?: string;
  needsReview?: boolean;
  priorRequired?: boolean;
  includedPieces?: string;
  base?: 'labor' | 'materials' | 'subtotal';
  percentBps?: number;
}
export interface Paper {
  reference: string;
  customer: string;
  equipment: string;
  serial: string;
  serviceDate: string;
  author: string;
  notes: string;
  teamId?: string;
  equipmentId?: string;
  workOrderId?: string; // attach to existing completed order
  newEquipment?: {
    name: string;
    serial: string;
    manufacturer: string;
    model: string;
    location: string;
  };
  performerId?: string;
  performerName?: string;
  meter?: number;
  approximate?: boolean;
  customerSummary?: string;
  po?: string;
  related?: string;
  invoiceDate?: string;
  dueDate?: string;
  approvedCents?: number; // pre-tax
  ceilingIncludesTax?: boolean;
  taxTreatment?: 'taxable' | 'exempt';
  ceilingCents?: number;
  disposition: 'invoice' | 'internal' | 'billed';
  holds: string[];
  reviewNote?: string;
  source?: Record<string, string>;
  matchEvidence?: string;
  newVisitReason?: string;
  holdDetails?: Record<string, string>;
  lines: PaperLine[];
}
export interface Movement {
  itemId: string;
  before: number;
  after: number;
  lineId: string;
}
export interface Slip {
  approval?: Approval | null;
  id: string;
  revision: number;
  paper: Paper;
  state: 'draft' | 'held' | 'ready' | 'internal' | 'billed' | 'pending' | 'posted' | 'check';
  workOrderId?: string;
  totalCents?: number;
  moves?: Movement[];
  corrections?: { reason: string; moves: Movement[]; at: string }[];
  invoice?: InvoiceReceipt;
  owner?: string;
  failure?: string;
  updatedAt?: string;
}
export interface InvoiceReceipt {
  // Creation amounts never change. QuickBooks check results are independent of the outstanding balance.
  hasTaxableLines?: boolean;
  currentTotalCents?: number;
  currentTaxCents?: number;
  amountsCheckedAt?: string;
  amountsChanged?: boolean;
  syncIssue?: boolean;
  payer?: string;
  status?: string;
  balanceCents?: number;
  lastCheck?: string;
  lastChange?: string;
  sentAt?: string;
  paidAt?: string;
  id: string;
  number: string;
  totalCents: number;
  taxCents: number;
  environment: string;
  realmId: string;
}
export interface InvoiceReview {
  fingerprint: string;
  payer: string;
  company: string;
  environment: string;
  realmId: string;
  taxStatus: string;
  customerMemo: string;
  descriptions: { id: string; description: string }[];
  subtotalCents: number;
  taxCents?: number | null;
  totalCents?: number | null;
}
export interface Grant {
  userId: string;
  teamIds: string[];
  createEquipment: boolean;
  issueStock: boolean;
  invoice: boolean;
}
export interface UnitRule {
  itemId: string;
  unit: string;
  countUnit: string;
  aliases?: string[];
  factor: number;
  priceCents: number;
}
export interface Settings {
  enabled: boolean;
  reviewer: string;
  laborCents?: number;
  travelCents?: number;
  mileageCents?: number;
  units: UnitRule[];
  aliases?: { name: string; teamId: string; evidence: string }[];
  confirmations?: { reference: string; note: string }[];
  grants: Grant[];
}
export interface Desk {
  jobs?: {
    id: string;
    equipmentId: string;
    title: string;
    serviceDate: string;
    reference?: string;
    description?: string;
    status?: string;
    billed?: boolean;
    reserved?: boolean;
    meter?: number;
    totalCents?: number;
  }[];
  sync?: { lastCheck?: string; lastAttempt?: string; issue?: string };
  priorIssues?: {
    id: string;
    itemId: string;
    quantity: number;
    source: string;
    reference: string;
    before?: number;
    after?: number;
    issuedAt?: string;
    sourceVerified?: boolean;
    eligible?: boolean;
    workOrderId?: string;
  }[];
  admin: boolean;
  settings: Settings;
  grant?: Grant;
  slips: Slip[];
  teams: { id: string; name: string; payer?: string; customerName?: string }[];
  equipment: {
    id: string;
    name: string;
    serial: string;
    teamId: string;
    model: string;
    manufacturer: string;
    meter?: number;
  }[];
  items: {
    id: string;
    name: string;
    sku: string;
    location: string;
    available: number;
  }[];
  members: { id: string; name: string }[];
}
export function lineCents(line: PaperLine) {
  if (line.usage === 'restock' || line.waived) return 0;
  const divisor = line.kind === 'labor' || line.kind === 'travel' ? 60 : 1;
  // Match PostgreSQL numeric rounding, including half-cent fractional units (1.005 × 100).
  const price = line.priceCents ?? 0;
  if (!Number.isFinite(line.quantity) || !Number.isSafeInteger(price)) return Number.NaN;
  const [significand, power = '0'] = Math.abs(line.quantity).toString().split('e');
  const [whole, fraction = ''] = significand.split('.');
  const scale = fraction.length - Number(power);
  const numerator = BigInt(whole + fraction) * BigInt(Math.abs(price)) * 10n ** BigInt(Math.max(0, -scale));
  const denominator = BigInt(divisor) * 10n ** BigInt(Math.max(0, scale));
  return (
    (line.kind === 'credit' ? -1 : 1) *
    Math.sign(line.quantity * price) *
    Number((2n * numerator + denominator) / (2n * denominator))
  );
}
