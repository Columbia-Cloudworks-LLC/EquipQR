import { describe, expect, it } from 'vitest';
import { lineCents, type PaperLine } from './contract';
import { parsePapers } from './importPaper';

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
