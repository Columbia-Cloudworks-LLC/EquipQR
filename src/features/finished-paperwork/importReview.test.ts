import { describe, expect, it } from 'vitest';
import { parsePapers } from './importPaper';

function read(time = '', status = '') {
  return parsePapers('ticket_ref,service_date,labor_and_billing_notes,invoice_status_note\n1,2026-12-30,"' + time + '","' + status + '"', [])[0].paper;
}
describe('review before saving imported slips', () => {
  it.each(['Drive 1.5 hours. Site 3.5 hours.', '1.5 hours drive, 3.5 hours labor', 'Travel 1.5 hours. Labor 3.5 hours.',
    'Labor 3.5 hours. Travel 1.5 hours.', '3.5 hours labor and 90 minutes travel'])('accounts for all of %s', time => {
    const { lines } = read(time);
    expect(lines).toHaveLength(2);
    expect(lines).toEqual(expect.arrayContaining([
      expect.objectContaining({kind:'travel', quantity:90, needsReview:true, evidence:expect.stringMatching(/drive|travel/i)}),
      expect.objectContaining({kind:'labor', quantity:210, needsReview:true, evidence:expect.stringMatching(/site|labor/i)}),
    ]));
  });
  it.each(['Drove 06:15-07:00, on-site 07:00-10:30, returned 11:15.', 'Travel 45 min labor 1 hr'])('requires review of %s', time => {
    expect(read(time)).toMatchObject({holds:['Confirm time'],lines:[]});
  });
  it('keeps verification separate from an exception or missing evidence', () => {
    expect(read('', 'PO BV-9099 received')).toMatchObject({po:'BV-9099',holds:['Verify PO']});
    expect(read('', 'No PO required').holds).toEqual(['Confirm PO waiver']);
    expect(read('', 'PO missing').holds).toEqual(['Missing PO']);
    expect(read('', 'PO received').holds).toEqual(['Verify PO']);
    expect(read('PO# X-100', 'PO Y-200 received').po).toBeUndefined();
  });
  it('distinguishes negation, rework and contradictory directions', () => {
    expect(read('', 'No warranty. Bill customer in full.')).toMatchObject({disposition:'invoice',holds:[]});
    expect(read('', 'Warranty rework. Do not bill.')).toMatchObject({disposition:'internal',holds:['Confirm internal work']});
    expect(read('', 'Warranty. Bill customer.').holds).toContain('Resolve billing conflict');
    expect(read('', 'Bill customer in full.').holds).toEqual([]);
  });
});
