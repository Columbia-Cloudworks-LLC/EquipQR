import { describe, expect, it } from 'vitest';
import { calculate, canSell, startDraft, usd } from './model';

const machine = {
  name: 'Tractor', serial: 'AB1234', make: 'Fabrikam', model: 'Q', kind: 'off_road',
  location: 'North yard', owner: 'shop', use: 'resale_inventory', hours: 120,
};

describe('private purchase and margin', () => {
  it('calculates cents separately from financing, trade credit and pass-through charges', () => {
    const totals = calculate({
      intake: { price: '20000.01', fees: '10', premium: '490.99', freight: '800.24', tax: '100', advance: '18000', balance: '17900' },
      costs: [{ amount: '795.67' }, { amount: '560' }, { amount: '340' }],
      sale: { price: '29500', trade: '2500', tax: '500', surcharge: '50' }, proofs: {},
    });
    expect(totals).toEqual({ landed: 2140124, work: 169567, invested: 2309691, margin: 640309, due: 2755000 });
    expect(usd(totals.margin)).toBe('$6,403.09');
  });

  it('keeps blanks distinct from malformed amounts and shows a loss', () => {
    const draft = startDraft();
    expect(calculate(draft).invested).toBe(0);
    draft.intake.price = '12.1';
    draft.sale.price = '10.12';
    expect(calculate(draft).margin).toBe(-198);
    for (const invalid of ['123.455', '1e2', '-5', '1,000', 'Infinity']) {
      draft.costs = [{ amount: invalid }];
      expect(calculate(draft).invested).toBeNaN();
    }
  });

  it('uses the existing identity without treating fleet hours as a purchase reading', () => {
    const { intake } = startDraft(undefined, machine);
    expect(intake).toMatchObject({ name: machine.name, serial: machine.serial, kind: machine.kind, use: machine.use });
    expect(intake).not.toHaveProperty('hours');
    expect(canSell(machine)).toBe(true);
    expect(canSell({ ...machine, use: 'rental_and_resale' })).toBe(true);
    expect(canSell({ ...machine, owner: 'customer' })).toBe(false);
    expect(canSell({ ...machine, use: 'shop_use' })).toBe(false);
    expect(canSell({ ...machine, use: 'rental_fleet' })).toBe(false);
    expect(canSell(null)).toBe(false);
  });
});
