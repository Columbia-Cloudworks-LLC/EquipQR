import { describe, expect, it } from 'vitest';
import { fieldWorkOrder, serviceText } from './fieldService';

describe('field work summaries', () => {
  it('keeps hours, parts and quantities and omits invoice fields on either work order shape', () => {
    const order = {
      title: 'Pump 42', description: '3 hours at $96/hr and 2 seals $86.00 per unit',
      invoice_balance_cents: 13400, invoiceStatus: 'open', quickbooks_invoice_number: 'A2',
    };
    expect(fieldWorkOrder(order)).toEqual({
      title: 'Pump 42', description: '3 hours at [price hidden] and 2 seals [price hidden]',
      invoice_balance_cents: null, invoiceStatus: null, quickbooks_invoice_number: null,
    });
    expect(order.invoice_balance_cents).toBe(13400);
  });

  it('also recognizes amounts written with currency codes', () => {
    expect(serviceText('Valve USD 1,200.50, labor 45 dollars')).not.toMatch(/1200|1,200|45/);
  });
});
