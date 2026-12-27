import { dispatchProposal } from './dispatch';
import { describe, expect, it } from 'vitest';
import { lineCents, type Desk, type PaperLine } from './contract';
import { packageCount } from './proposal';
import { parsePapers, proposeFromNotes } from './importPaper';

describe('paperwork CSV intake', () => {
  it('retains quoted notes verbatim, without guessing rates, a year or a meter', () => {
    const [row] = parsePapers(
      '\uFEFFticket_ref,service_date,hour_meter,raw_tech_notes,invoice_status_note\nA,12/25,~501,"Oil, 2 gal\nfrom truck",Hold for PO',
      [],
    );
    expect(row.paper.notes).toContain('Oil, 2 gal\nfrom truck');
    expect(row.paper).toMatchObject({ serviceDate: '', holds: ['Missing PO', 'Service date'], lines: [] });
    expect(row.paper.meter).toBeUndefined();
    expect(row.paper.equipmentId).toBeUndefined();
  });
  it('recognizes existing and within-file references across case and whitespace', () => {
    const rows = parsePapers('ticket_ref,service_date\n a ,2026-02-29\nB,12/25/26\nb,2024-02-29', ['A']);
    expect(rows.map((r) => r.duplicate)).toEqual([true, false, true]);
    expect(rows.map((r) => r.paper.serviceDate)).toEqual(['', '2026-12-25', '2024-02-29']);
  });
  it('does not convert a hold to a bill or make an adhoc tax decision', () => {
    const rows = parsePapers(
      'ticket_ref,service_date,invoice_status_note\n1,12/20/26,internal rework - do not bill\n2,12/21/26,Confirm tax exemption\n3,12/22/26,Attach signed sheet',
      [],
    );
    expect(rows.map((r) => r.paper.holds)).toEqual([
      ['Confirm internal work'],
      ['Tax exemption'],
      ['Signed document'],
    ]);
    expect(rows[0].paper.disposition).toBe('internal');
  });
  it('holds uncertain billing names and potential prior deductions without selecting a team', () => {
    const [first, second] = parsePapers(
      'ticket_ref,service_date,customer_as_written,parts_and_inventory_notes\n1,11/20/26,Braz,Qty reduced from 2 to 1\n2,11/21/26,Brazos,filter',
      [],
      [{ id: 'one', name: 'A', payer: 'Brazos' }],
    );
    expect(first.paper.holds).toEqual(['Parts or stock', 'Customer or payer']);
    expect(second.paper.holds).toEqual([]);
    expect(second.paper.teamId).toBeUndefined();
  });
  it.each(['ticket_ref,bad\n12,foo', 'ticket_ref,tech_author\n,Joe', 'ticket_ref,tech_author\nabc,Joe,Dan'])(
    'rejects data loss before saving any row',
    (csv) => expect(() => parsePapers(csv, [])).toThrow(),
  );
});

describe('line rounding', () => {
  const base: PaperLine = {
    id: 'l',
    description: 'Material',
    unit: 'gal',
    priceSource: 'Rate card',
    usage: 'none',
    kind: 'supply',
    quantity: 1.005,
    priceCents: 100,
  };
  it('rounds at the half cent like numeric and handles minutes without rounding hours', () => {
    expect(lineCents(base)).toBe(101);
    expect(lineCents({ ...base, quantity: 40, kind: 'labor', priceCents: 9600 })).toBe(6400);
    expect(lineCents({ ...base, usage: 'restock' })).toBe(0);
    expect(lineCents({ ...base, waived: true })).toBe(0);
  });
});

describe('reviewable paper suggestions', () => {
  function example(parts: string, billing: string, status = 'Ready', service = 'Ran 45 mins for testing') {
    const csv = [
      'ticket_ref,service_date,parts_and_inventory_notes,labor_and_billing_notes,invoice_status_note,raw_tech_notes',
      ['unfamiliar-ref', '2026-10-14', parts, billing, status, service]
        .map((v) => '"' + v.replaceAll('"', '""') + '"')
        .join(','),
    ].join('\n');
    return parsePapers(csv, [])[0].paper;
  }
  it('keeps repair notes out of time charges and separates travel and replenishment', () => {
    const p = example(
      'off Truck 3: 1x Filter (used my last one, grab 2 from shop), 1 can cleaner',
      '2.25 hrs site + 45 min drive (30 mi)',
    );
    expect(p.lines.map((l) => [l.kind, l.quantity, l.usage])).toEqual([
      ['labor', 135, 'none'],
      ['travel', 45, 'none'],
      ['mileage', 30, 'none'],
      ['part', 1, 'stock'],
      ['part', 2, 'restock'],
      ['part', 1, 'stock'],
    ]);
    expect(packageCount(p.lines)).toBe(2);
    expect(p.lines.at(-1)?.source).toBe('Truck 3');
    expect(p.lines.every((l) => l.needsReview && l.evidence)).toBe(true);
    expect(p.lines[0].evidence?.trim()).toBe('2.25 hrs site');
    expect(p.lines.every((l) => !l.itemId)).toBe(true);
  });
  it('reconstructs proposals from a previous import without overwriting existing work', () => {
    const p = example('1x Micro switch (Bin C-3), 2 gal Bulk fluid', '1.5 hrs shop + Diagnostic fee.');
    expect(proposeFromNotes(p)).toBeUndefined();
    const old = { ...p, source: undefined, lines: [] };
    const proposed = proposeFromNotes(old);
    expect(proposed?.source).toEqual(p.source);
    expect(proposed?.lines.map((l) => l.evidence)).toEqual(p.lines.map((l) => l.evidence));
    expect(old.lines).toHaveLength(0);
  });
  it('detects an earlier withdrawal without guessing a new quantity', () => {
    const p = example(
      'Deduct Shop Stock: 1x Pump Kit (Special Shelf S-1, Qty reduced from 2 to 1), shop rags',
      '2 hrs',
    );
    expect(p.lines[1]).toMatchObject({
      usage: 'prior',
      priorRequired: true,
      quantity: 1,
      source: 'Special Shelf S-1',
    });
    expect(p.lines[2].quantity).toBe(0);
    expect(p.holds).toContain('Parts or stock');
  });
  it('keeps the marked-up lot together and asks what the percentage and limit apply to', () => {
    const p = example(
      'Special Order from Vendor (Vendor Inv #734): 2x Pins, 2x Springs, 2x Bushings - Cost $318.40, apply standard 30% markup. Pulled 1 tube grease from shop cage.',
      '4.0 hrs shop labor @ $135/hr. Add 5% shop supplies. PO# ABC-11. Customer is NOT tax exempt.',
      'Ready',
      'Approved up to $1,200.',
    );
    expect(p).toMatchObject({ po: 'ABC-11', ceilingCents: 120000, taxTreatment: 'taxable' });
    expect(p.lines[0]).toMatchObject({ priceCents: 13500, quantity: 240 });
    expect(p.lines[1]).toMatchObject({ percentBps: 500, priceCents: null });
    expect(p.lines[2]).toMatchObject({
      usage: 'outside',
      unit: 'lot',
      quantity: 1,
      description: '2x Pins, 2x Springs, 2x Bushings',
      costCents: 31840,
      markupBps: 3000,
      priceCents: 41392,
    });
    expect(packageCount(p.lines)).toBe(4);
    expect(p.holds).toEqual(expect.arrayContaining(['Vendor amount', 'Percentage base']));
  });
  it('keeps pass-through freight outside the glass markup and detects tax, PO and core holds', () => {
    const p = example(
      'Ordered from Dealer (Vendor Inv #T-1): 1x Front Glass ($410 cost + $45 freight, pass freight through + 25% markup on glass). 1x blade from shop stock.',
      '2 hrs shop + $25 glass disposal fee. Needs PO from Ray. Verify tax exempt status.',
      'Ready - remember core credit',
    );
    expect(p.lines.filter((l) => l.usage === 'outside')).toHaveLength(1);
    expect(p.lines.find((l) => l.usage === 'outside')).toMatchObject({
      description: 'Front Glass',
      unit: 'each',
      priceCents: 51250,
    });
    expect(p.lines.find((l) => l.description === 'Freight')?.priceCents).toBe(4500);
    expect(p.lines.find((l) => l.kind === 'credit')).toMatchObject({ priceCents: null, needsReview: true });
    expect(p.holds).toEqual(expect.arrayContaining(['Tax exemption', 'Missing PO', 'Core return']));
  });
  it('requires a description when the vendor note still contains private pricing', () => {
    const p = example('Vendor Bill: 2x tires at dealer cost plus 20% markup', '');
    expect(p.lines[0]).toMatchObject({ unit: 'lot', description: '', needsReview: true });
    expect(p.lines[0].evidence).toContain('dealer cost');
  });
  it('preserves the original internal ticket link, waiver and ambiguous vendor grouping', () => {
    const p = example(
      'Pulled from shop bin: 1x Washer; 1 qt Bulk 15W-40',
      '0.5 hr labor - NO CHARGE (internal rework on ticket 432).',
      'Log $0 invoice - do not bill',
    );
    expect(p).toMatchObject({ related: '432', disposition: 'internal' });
    const vendor = example(
      'Vendor Bill (Giddings Tire #3310): 2x 12-16.5 12-ply tires mounted ($540 cost, 20% markup). Shop stock deduction: 4x Teeth + 4x Pins (Bin G-01, stock now 0 - reorder 12).',
      '1 hr labor. Waive shop supplies per lead.',
    );
    expect(vendor.lines.find((l) => l.kind === 'supply')?.waived).toBe(true);
    expect(vendor.lines.find((l) => l.usage === 'outside')).toMatchObject({
      priceCents: 64800,
      unit: 'lot',
      quantity: 1,
      description: '2x 12-16.5 12-ply tires mounted',
      includedPieces: '2x 12-16.5 12-ply tires mounted',
      needsReview: true,
    });
    expect(vendor.lines.find((l) => l.usage === 'restock')?.quantity).toBe(12);
    expect(vendor.holds).toContain('Vendor amount');
  });
});
describe('resuming a partly priced import', () => {
  it('merges missing lines once, preserving original IDs, prices, source, supplier and visit', () => {
    const csv =
      'ticket_ref,service_date,labor_and_billing_notes,parts_and_inventory_notes\nExample,11/2/26,4.0 hrs shop labor @ $135/hr. Add 5% supplies. PO# T-123.,Special Order from Dealer: 2x Pins - Cost $318.40 apply standard 30% markup. Pulled 1 tube grease.';
    const p = parsePapers(csv, [])[0].paper;
    const first: PaperLine = {
      id: 'laborA',
      kind: 'labor',
      quantity: 240,
      unit: 'min',
      description: 'Repair labor',
      priceSource: 'paper',
      priceCents: 13500,
      usage: 'none',
    };
    const second: PaperLine = {
      id: 'lot1',
      kind: 'part',
      quantity: 1,
      unit: 'lot',
      description: 'Repair lot',
      priceSource: 'paper',
      priceCents: 41392,
      costCents: 31840,
      markupBps: 3000,
      usage: 'outside',
      source: 'Supplier reference',
    };
    const legacy = { ...p, source: undefined, lines: [first, second], workOrderId: 'job' };
    const updated = { ...legacy, ...proposeFromNotes(legacy) };
    expect(updated.workOrderId).toBe('job');
    expect(updated.lines).toHaveLength(4);
    expect(updated.lines[0]).toMatchObject(first);
    expect(updated.lines[1]).toMatchObject(second);
    expect(updated.lines[2]).toMatchObject({ kind: 'supply', percentBps: 500, needsReview: true });
    expect(updated.lines[3]).toMatchObject({ kind: 'part', quantity: 1, unit: 'tube', needsReview: true });
    expect(proposeFromNotes(updated)).toBeUndefined();
  });
});
describe('Dispatch evidence ambiguity', () => {
  it.each([
    'Dispatch D-1 confirms 2024-05-10, unit 07/08.',
    'Dispatch D-2 confirms 2024-05-10, unit 07. Net 30.',
    'Terms Net 30/60.',
  ])('declines incomplete or conflicting choices on %s', (note) => {
    const desk: Desk = {
      admin: false,
      members: [],
      items: [],
      slips: [],
      teams: [{ id: 'a', name: 'Client' }],
      equipment: [{ id: 'm', teamId: 'a', serial: 'S7', manufacturer: 'Maker', model: 'Loader', name: 'Unit 07' }],
      settings: {
        enabled: true,
        reviewer: 'Owner',
        grants: [],
        units: [],
        confirmations: [{ reference: 'D-1', note }],
      },
    };
    const paper = parsePapers('ticket_ref,customer_as_written\nD-1,Client', [])[0].paper;
    expect(dispatchProposal(desk, paper, '2026-12-26', false).fields).toEqual({});
  });
});
