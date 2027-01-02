import { describe, it, expect } from 'vitest';
import { calendarDate, hundredths, lineTotal, parseTiers, quoteLine, sellingPrice } from './pricing';

describe('parts pricing', () => {
  it('keeps cost by default and switches at each inclusive threshold', () => {
    const tiers = parseTiers([{ cost: '0', markup: '50' }, { cost: '10,50', markup: '12.5' }, { cost: '500', markup: '0' }]);
    expect(tiers).toEqual([{ from: 0, bps: 5000 }, { from: 1050, bps: 1250 }, { from: 50000, bps: 0 }]);
    if (!tiers) throw new Error('Expected valid tiers');
    expect(sellingPrice(25, [])).toEqual({ cents: 25, bps: 0 });
    expect(sellingPrice(1049, tiers).cents).toBe(1574);
    expect(sellingPrice(1050, tiers).cents).toBe(1181);
    expect(sellingPrice(50000, tiers).cents).toBe(50000);
    expect(sellingPrice(0, tiers).cents).toBe(0);
  });

  it('accepts disabling the matrix and rejects gaps at zero, duplicate floors and invalid rates', () => {
    expect(parseTiers([])).toEqual([]);
    expect(parseTiers([{ cost: '1', markup: '5' }])).toBeNull();
    expect(parseTiers([{ cost: '0', markup: '5' }, { cost: '0', markup: '7' }])).toBeNull();
    for (const markup of ['-1', '0.001', '', '1000.01', '5%']) {
      expect(parseTiers([{ cost: '0', markup }])).toBeNull();
    }
  });
});

describe('estimate amounts', () => {
  it('matches whole-cent server rounding when quoting fractional hours', () => {
    const row = { description: ' Labor ', quantity: '1,50', price: '1.01' };
    expect(quoteLine(row)).toEqual({ description: 'Labor', quantity: 1.5, cents: 101 });
    expect(lineTotal({ quantity: 1.5, cents: 101 })).toEqual(152);
    expect(hundredths('1,23')).toEqual(123);
    expect(quoteLine({ ...row, quantity: '0' })).toBeNull();
    expect(quoteLine({ ...row, price: '2.000' })).toBeNull();
    expect(quoteLine({ ...row, description: '   ' })).toBeNull();
  });

  it('uses the local calendar for core deadlines', () => {
    expect(calendarDate(new Date(2026, 0, 8, 23, 59))).toEqual('2026-01-08');
  });
});
