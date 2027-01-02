import { formatWorkOrderCostCurrency } from '@/features/work-orders/utils/workOrderCostFormatters';
import { lineCents, type Desk, type Paper, type PaperLine, type ChargeKind, type Slip } from './contract';

import { verifiedPayer, machineEvidence, sameVisits, machineConflicts, unitNumber } from './matching';

export const money = formatWorkOrderCostCurrency;
export const kinds: Record<ChargeKind, string> = {
  labor: 'Labor',
  travel: 'Travel time',
  mileage: 'Mileage',
  part: 'Part',
  supply: 'Supplies',
  fee: 'Fee',
  credit: 'Core credit',
};
export const reasons = [
  'Customer or payer',
  'Equipment match',
  'Service date',
  'Parts or stock',
  'Price or approval',
  'Missing PO',
  'Tax exemption',
  'Signed document',
  'Possible duplicate',
  'Vendor amount',
  'Percentage base',
  'Core return',
  'Accounting setup',
  'Other',
];
export const states: Record<Slip['state'], string> = {
  draft: 'Draft',
  held: 'On hold',
  ready: 'Ready for review',
  internal: 'Internal · No charge',
  billed: 'Already billed',
  pending: 'Checking invoice',
  posted: 'Invoice created',
  check: 'Check invoice',
};

export function newSlip(): Slip {
  return {
    id: crypto.randomUUID(),
    state: 'draft',
    revision: 0,
    paper: {
      reference: '',
      customer: '',
      serial: '',
      equipment: '',
      author: '',
      serviceDate: '',
      notes: '',
      disposition: 'invoice',
      holds: [],
      lines: [],
    },
  };
}
export const normalize = (s: string) => s.trim().toLowerCase();
export const isTime = (kind: ChargeKind) => kind === 'labor' || kind === 'travel';

export function findDuplicate(slips: Slip[], id: string, reference: string, workOrderId?: string) {
  const ref = normalize(reference);
  return slips.find(
    (s) =>
      s.id !== id &&
      ((ref && normalize(s.paper.reference) === ref) ||
        (workOrderId && (s.workOrderId === workOrderId || s.paper.workOrderId === workOrderId))),
  );
}

export function reviewerName(desk: Desk, slip: Slip) {
  const owner = slip.owner || desk.settings.reviewer;
  const member = desk.members.find((m) => m.id === owner);
  if (member) return member.name;
  return /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(owner) ? 'Shop reviewer' : owner || 'Shop owner';
}

export function findMatches(desk: Desk, paper: Paper, term: string) {
  const query = normalize(term);
  const unit = unitNumber(term);
  const serial = normalize(paper.serial);
  const result = desk.equipment
    .filter((e) => e.teamId === paper.teamId)
    .map((asset) => {
      const sn = normalize(asset.serial || '');
      const name = normalize(asset.name);
      const fields = [name, asset.model, asset.manufacturer, sn];
      const exact = !!serial && serial === sn;
      const unitMatch = !!unit && unitNumber(name) === unit;
      const partial = !!serial && !exact && sn.includes(serial);
      return {
        asset,
        exact,
        partial,
        unitMatch,
        show: unitMatch || fields.some((s) => normalize(s || '').includes(query)),
      };
    });
  return result
    .filter((r) => r.show)
    .sort((a, b) => Number(b.exact) - Number(a.exact) || Number(b.unitMatch) - Number(a.unitMatch));
}

export function shopPrice(line: PaperLine, desk: Desk) {
  const { laborCents, travelCents, mileageCents, units } = desk.settings;
  if (line.kind === 'labor') return laborCents;
  if (line.kind === 'travel') return travelCents;
  if (line.kind === 'mileage') return mileageCents;
  if (line.usage === 'stock' || line.usage === 'prior') {
    return units.find((u) => u.itemId === line.itemId && u.unit === line.unit)?.priceCents;
  }
}

export function addLine(kind: ChargeKind, desk: Desk): PaperLine {
  const time = isTime(kind);
  const rate = time || kind === 'mileage';
  const line: PaperLine = {
    id: crypto.randomUUID(),
    kind,
    description: rate ? kinds[kind] : '',
    quantity: rate ? 0 : 1,
    unit: time ? 'min' : kind === 'mileage' ? 'mi' : 'each',
    usage: kind === 'part' ? 'stock' : 'none',
    priceCents: null,
    priceSource: '',
  };
  line.priceCents = shopPrice(line, desk) ?? null;
  line.priceSource = line.priceCents !== null ? 'shop' : 'paper';
  return line;
}

export function counted(quantity: number, factor: number) {
  const units = quantity * factor;
  return units > 0 && Number.isSafeInteger(Math.round(units)) && Math.abs(units - Math.round(units)) < 0.00000001
    ? Math.round(units)
    : undefined;
}

export const hasUnknownPrice = (line: PaperLine) =>
  !line.waived && line.usage !== 'restock' && line.priceCents == null;
export function summarize(paper: Paper) {
  const invoice = paper.disposition === 'invoice';
  const cents = invoice ? paper.lines.reduce((sum, l) => sum + lineCents(l), 0) : 0;
  const missing = invoice ? paper.lines.filter(hasUnknownPrice).length : 0;
  const difference = invoice && !missing && paper.approvedCents != null ? cents - paper.approvedCents : null;
  return { cents, missing, difference };
}

export function movements(slip: Slip, desk: Desk) {
  const items = new Map(desk.items.map((i) => [i.id, i]));
  const rules = desk.settings.units;
  const used = new Map<string, number>();
  return slip.paper.lines
    .filter((l) => l.usage === 'stock')
    .map((line) => {
      const item = items.get(line.itemId ?? '');
      const prior = slip.moves?.find((m) => m.lineId === line.id);
      const rule = rules.find((r) => r.itemId === line.itemId && r.unit === line.unit);
      const qty = rule && counted(line.quantity, rule.factor);
      const before = prior?.before ?? (item ? item.available - (used.get(item.id) ?? 0) : undefined);
      const after = prior?.after ?? (before != null && qty != null ? before - qty : undefined);
      if (!prior && item && qty) used.set(item.id, (used.get(item.id) ?? 0) + qty);
      return { line, item, rule, qty, before, after, recorded: !!prior };
    });
}

export function percentageAmount(paper: Paper, line: PaperLine) {
  if (!line.base || !line.percentBps) return null;
  const baseLines = paper.lines.filter(
    (l) =>
      !l.percentBps &&
      !l.waived &&
      l.usage !== 'restock' &&
      (line.base === 'subtotal' ||
        (line.base === 'labor' && l.kind === 'labor') ||
        (line.base === 'materials' && (l.kind === 'part' || l.kind === 'supply'))),
  );
  if (!baseLines.length || baseLines.some(hasUnknownPrice)) return null;
  const cents = baseLines.reduce((n, l) => n + lineCents(l), 0);
  return { cents, priceCents: Math.round((cents * line.percentBps) / 10000) };
}

export function proposedCharges(paper: Paper) {
  return paper.lines.filter(line => !line.waived && line.usage !== 'restock').map(line => ({
    description: line.description,
    quantity: isTime(line.kind) ? line.quantity / 60 : line.quantity,
    cents: line.kind === 'credit' && line.priceCents != null ? -line.priceCents : line.priceCents,
  }));
}

export function readiness(slip: Slip, desk: Desk, stockOnly = false) {
  const p = slip.paper;
  const errors: string[] = [];
  const team = desk.teams.find((t) => t.id === p.teamId);
  const equipment = desk.equipment.find((e) => e.id === p.equipmentId && e.teamId === p.teamId);
  if (p.performerName !== undefined && !p.performerName.trim())
    errors.push('Enter the name from the paper or choose Unknown.');
  if (!p.reference.trim()) errors.push('Enter the paper number.');
  if (findDuplicate(desk.slips, slip.id, p.reference, p.workOrderId))
    errors.push('Open the existing paper or check the reference.');
  if (!p.serviceDate || p.serviceDate > new Date().toISOString().slice(0, 10)) {
    errors.push('Confirm the actual service date, including the year.');
  }
  if (
    p.workOrderId &&
    !slip.workOrderId &&
    !desk.jobs?.some(
      (j) => j.id === p.workOrderId && j.equipmentId === p.equipmentId && j.serviceDate === p.serviceDate,
    )
  ) {
    errors.push('Check the completed visit against this machine and date.');
  }
  const candidates = sameVisits(desk, p);
  if (!slip.workOrderId && equipment && !p.workOrderId && candidates.length && !p.newVisitReason?.trim()) {
    errors.push(
      'Compare this visit with the existing record. Link the visit or explain why this one is different.',
    );
  }
  if (
    !slip.workOrderId &&
    p.workOrderId &&
    desk.jobs?.some(
      (j) =>
        j.id === p.workOrderId &&
        (j.billed || (j.reserved && normalize(j.reference ?? '') !== normalize(p.reference))),
    )
  ) {
    errors.push('This visit is already billed or reserved. Check the original visit.');
  }
  if (!slip.workOrderId && equipment && machineConflicts(p, equipment) && !machineEvidence(p)?.trim()) {
    errors.push('Record how you verified the machine against the different identifier or model.');
  }
  if (p.lines.some((l) => l.needsReview && (!stockOnly || l.usage === 'stock' || l.usage === 'prior'))) {
    errors.push('Check each suggestion against its source and confirm the correct lines.');
  }
  if (p.lines.some((l) => l.priorRequired && (l.usage !== 'prior' || !l.priorId))) {
    errors.push(
      'The paper reports a previous withdrawal. Match the original movement before recording any stock.',
    );
  }
  if ((!stockOnly && p.disposition === 'invoice' && !p.customer.trim()) || !team)
    errors.push(p.disposition === 'invoice' && !stockOnly
      ? 'Copy the customer and select their team.' : 'Select the team that keeps this machine.');
  if (!equipment && !p.newEquipment) errors.push('Match the machine or add it to this team.');
  if (p.newEquipment && !slip.workOrderId) {
    if (!desk.admin && !desk.grant?.createEquipment) errors.push('Permission to add equipment is required.');
    const e = p.newEquipment;
    const missing = [
      !e.name?.trim() && 'name',
      !e.serial?.trim() && 'verified serial or PIN',
      !e.manufacturer?.trim() && 'manufacturer',
      !e.model?.trim() && 'model',
      !e.location?.trim() && 'location',
    ].filter((field): field is string => !!field);
    if (missing.length) {
      errors.push('Enter the new machine’s ' + new Intl.ListFormat('en-US').format(missing) + '.');
    }
    if (desk.equipment.some((item) => item.serial && normalize(item.serial) === normalize(e.serial))) {
      errors.push('A machine already has this serial. Check the match before adding it.');
    }
  }
  if (p.meter != null && p.meter < 0) errors.push('Check the meter reading.');
  const moves = movements(slip, desk).filter((m) => !m.recorded);
  if (moves.some((m) => m.line.quantity > 1000000)) errors.push('Check the quantity of stock used.');
  if (
    stockOnly &&
    p.holds.some((h) => ['Equipment match', 'Service date', 'Parts or stock', 'Possible duplicate'].includes(h))
  ) {
    errors.push('Resolve the machine, date, stock or duplicate hold before recording usage.');
  }
  if (stockOnly && !p.holds.length) errors.push('Set a billing hold first.');
  if (stockOnly && !moves.length) errors.push('Add a stock line to record usage.');
  if (moves.length && !(desk.admin || desk.grant?.issueStock)) errors.push('Stock permission is required.');
  if (
    moves.some(
      (m) =>
        !m.item ||
        !m.item.location.trim() ||
        !m.qty ||
        m.qty > 2147483647 ||
        !m.line.description.trim() ||
        m.qty !== m.line.stockQuantity ||
        m.item.location !== (m.line.source ?? ''),
    )
  ) {
    errors.push('Check each stock item, unit and exact count.');
  }
  if (moves.some((m) => m.after != null && m.after < 0))
    errors.push('There is not enough stock at this location.');
  if (
    moves.some((m) =>
      desk.priorIssues?.some(
        (i) => i.workOrderId === p.workOrderId && i.eligible !== false && p.workOrderId && i.itemId === m.item?.id,
      ),
    )
  ) {
    errors.push('This visit already used this item. Match its previous issue instead of taking it again.');
  }
  if (
    p.lines.some(
      (l) =>
        l.usage === 'prior' &&
        desk.priorIssues?.some((m) => m.id === l.priorId && m.sourceVerified === false) &&
        !l.evidence?.split('Bin proof · ')[1]?.trim(),
    )
  )
    errors.push('Record proof of the original issue location.');
  if (stockOnly) return errors;
  if (p.disposition === 'invoice' && slip.approval?.state === 'review')
    errors.push('Review repair approval before invoicing. Check the signed scope and current charges.');
  if (p.holds.length) errors.push('Resolve the holds or set this slip aside.');
  if (
    p.lines.some(
      (l) =>
        !l.description.trim() ||
        !l.unit.trim() ||
        l.quantity <= 0 ||
        l.quantity > 1000000 ||
        !/^\d+(\.\d{1,6})?$/.test(String(l.quantity)) ||
        (isTime(l.kind) && !Number.isSafeInteger(l.quantity)),
    )
  ) {
    errors.push(
      'Enter a description, unit and positive quantity. Use whole minutes for time and up to six decimals for other units.',
    );
  }
  const prior = p.lines.filter((l) => l.usage === 'prior');
  if (
    prior.some(
      (l) =>
        !p.workOrderId ||
        !desk.priorIssues?.some(
          (m) =>
            m.id === l.priorId &&
            m.eligible !== false &&
            m.itemId === l.itemId &&
            m.workOrderId === p.workOrderId &&
            m.quantity === l.stockQuantity &&
            m.source === l.source,
        ),
    )
  ) {
    errors.push('Match the previous stock issue to this completed visit.');
  }
  if (new Set(prior.map((l) => l.priorId)).size < prior.length)
    errors.push('Use each previous stock issue only once.');
  if (p.disposition === 'billed' && !p.related?.trim()) errors.push('Enter the previous invoice number.');
  if (p.disposition !== 'invoice') return errors;
  if (!desk.admin && !desk.grant?.invoice) errors.push('Invoice permission is required.');
  if (team && !team.payer) errors.push('This team needs a verified QuickBooks customer.');
  if (team?.payer && p.customer.trim() && !verifiedPayer(desk, p)) {
    errors.push(desk.admin ? 'Verify the billing name or alias in Shop setup.'
      : 'The billing customer needs an approved name or alias. Set this aside for the shop owner.');
  }
  if (
    p.lines.some(
      (l) =>
        l.percentBps != null &&
        (l.percentBps <= 0 ||
          l.percentBps > 10000 ||
          !l.evidence?.trim() ||
          l.quantity !== 1 ||
          !l.base ||
          l.priceCents == null ||
          percentageAmount(p, l)?.priceCents !== l.priceCents),
    )
  ) {
    errors.push('Choose a percentage base and check the calculated charge.');
  }
  if (
    p.lines.some(
      (l) =>
        l.kind === 'credit' &&
        (!l.evidence?.trim() ||
          l.quantity !== 1 ||
          l.waived ||
          l.markupBps != null ||
          l.usage !== 'none' ||
          l.priceSource !== 'paper'),
    )
  ) {
    errors.push('Document the returned core and enter a single positive credit amount.');
  }
  const credits = p.lines.filter((l) => l.kind === 'credit').reduce((n, l) => n + (l.priceCents ?? 0), 0);
  if (credits > p.lines.filter((l) => l.kind === 'part').reduce((n, l) => n + lineCents(l), 0)) {
    errors.push('The credit needs a matching part charge on this invoice.');
  }
  if (!p.invoiceDate || !p.dueDate || p.dueDate < p.invoiceDate) errors.push('Check the invoice and due dates.');
  if (
    p.lines.some((l) => l.usage !== 'restock' && (l.waived || l.priceSource === 'paper') && !p.reviewNote?.trim())
  ) {
    errors.push('Record where each manual price or waiver was approved.');
  }
  if (p.lines.some((l) => l.priceSource === 'shop' && l.priceCents !== shopPrice(l, desk))) {
    errors.push('A shop rate changed. Select the current rate or document an approved price.');
  }
  const totals = summarize(p);
  if (totals.missing) errors.push('Check the missing prices.');
  if (
    p.lines.some(
      (l) =>
        l.usage !== 'restock' &&
        !l.waived &&
        l.priceCents != null &&
        ((l.kind === 'credit' ? l.priceCents : lineCents(l)) < 1 || l.priceCents > 999999999),
    )
  ) {
    errors.push('Use a positive sale price. Choose Waived for a free line.');
  }
  if (
    p.lines.some(
      (l) => l.markupBps != null && (l.markupBps < 0 || l.markupBps > 999999 || !l.costCents || l.costCents < 0),
    )
  ) {
    errors.push('Check the supplier cost and markup.');
  }
  if (totals.cents <= 0) errors.push('Add a priced line or choose internal work.');
  if (totals.difference) errors.push('Match the approved pre-tax subtotal.');
  if (p.ceilingCents != null && totals.cents > p.ceilingCents) errors.push('This exceeds the approval limit.');
  return errors;
}

export function invoiceAmounts(inv: NonNullable<Slip['invoice']>) {
  // Neither a customer label nor its balance proves that any line was taxed.
  const voided = inv.status?.trim().toLowerCase() === 'voided';
  const checked =
    !inv.syncIssue &&
    inv.amountsCheckedAt &&
    Number.isFinite(Date.parse(inv.amountsCheckedAt)) &&
    (!inv.lastCheck || Date.parse(inv.lastCheck) === Date.parse(inv.amountsCheckedAt)) &&
    inv.currentTotalCents != null &&
    inv.currentTaxCents != null &&
    (!voided || (inv.currentTotalCents === 0 && inv.currentTaxCents === 0))
      ? { at: inv.amountsCheckedAt, total: inv.currentTotalCents, tax: inv.currentTaxCents }
      : undefined;
  const changed =
    !!checked && (inv.amountsChanged === true || checked.total !== inv.totalCents || checked.tax !== inv.taxCents);
  const zeroTax =
    inv.hasTaxableLines === true &&
    (checked?.tax ?? inv.taxCents) === 0 &&
    (checked?.total ?? inv.totalCents) > 0 &&
    !voided;
  // A status timestamp is also written at creation. Only a later amount observation
  // verifies the receipt. Incomplete observations and terminal invoices need review.
  const pending =
    !checked &&
    !inv.syncIssue &&
    inv.amountsCheckedAt == null &&
    inv.currentTotalCents == null &&
    inv.currentTaxCents == null &&
    (inv.status?.trim()
      ? /^(draft|sent|viewed|partially_paid|overdue)$/i.test(inv.status.trim())
      : !inv.paidAt);
  return { checked, changed, zeroTax, pending };
}

// The server replaces either transient notice with a failure after five minutes.
export function batchInProgress(sync: Desk['sync']) {
  return sync?.issue === 'Invoice check in progress.' ||
    sync?.issue === 'Scheduled check queued. Waiting for confirmation.';
}

export const pendingVerificationHelp =
  'Invoices are saved. QuickBooks amounts are checked in hourly batches and may take more than one round. You can keep working without submitting again.';

export function awaitingVerification(s: Slip) {
  return s.state === 'posted' && !!s.invoice && invoiceAmounts(s.invoice).pending;
}

export function invoiceStatus(inv: NonNullable<Slip['invoice']>) {
  const state = inv.status?.replaceAll('_', ' ').trim();
  if (state?.toLowerCase() === 'voided') return 'Voided';
  // QuickBooks preserves the first payment date even when a later revision reopens the invoice.
  if (state?.toLowerCase() === 'paid' || (!state && inv.paidAt)) {
    return (inv.balanceCents ?? 0) > 0 ? 'Check in QuickBooks' : 'Paid';
  }
  if (inv.sentAt && (!state || /unsent|draft/i.test(state))) return 'Sent';
  if (state?.toLowerCase() === 'draft') return 'Draft invoice';
  if (state) return state.charAt(0).toUpperCase() + state.slice(1);
  const total = invoiceAmounts(inv).checked?.total ?? inv.totalCents;
  return inv.balanceCents != null && inv.balanceCents < total ? 'Payment recorded' : 'Created unsent';
}
