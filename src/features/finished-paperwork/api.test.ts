import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkInvoice,
  commitSlip,
  configure,
  exportInvoice,
  getDesk,
  hasAccess,
  issueStock,
  reverseStock,
  reviewInvoice,
  saveSlip,
} from './api';
import type { Slip } from './contract';

const { rpc, invoke } = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc, functions: { invoke } } }));
const paper: Slip['paper'] = {
  reference: 'QA-26B',
  customer: 'Company A',
  serviceDate: '2026-12-25',
  serial: 'B',
  equipment: 'Forklift',
  notes: 'Office only',
  author: '',
  holds: [],
  lines: [],
  disposition: 'invoice',
};
const slip: Slip = { id: 'b', revision: 4, paper, state: 'draft' };
const settings = { enabled: true, reviewer: 'Owner', units: [], grants: [] };

beforeEach(() => {
  vi.resetAllMocks();
});
describe('Paperwork requests', () => {
  it('requires explicit permission and never trusts a truthy value', async () => {
    rpc
      .mockResolvedValueOnce({ data: 'true' })
      .mockResolvedValueOnce({ data: true })
      .mockResolvedValueOnce({ error: { message: 'No access' } });
    expect(await hasAccess('shop')).toBe(false);
    expect(await hasAccess('shop')).toBe(true);
    await expect(getDesk('shop')).rejects.toThrow('No access');
  });
  it('keeps shop, slip, reason and expected revision on each separate operation', async () => {
    rpc.mockResolvedValueOnce({ data: settings }).mockResolvedValue({ data: slip });
    expect(await configure('shop', settings)).toEqual(settings);
    await saveSlip('shop', 'b', 4, paper);
    await issueStock('shop', slip);
    await reverseStock('shop', slip, 'Incorrect source');
    await commitSlip('shop', slip);
    const params = { id: 'b', revision: 4 };
    expect(rpc.mock.calls.map(([, args]) => [args.p_action, args.p_params])).toEqual([
      ['configure', { settings }],
      ['save', { ...params, paper }],
      ['issue', params],
      ['reverse', { ...params, reason: 'Incorrect source' }],
      ['commit', params],
    ]);
    for (const [name, args] of rpc.mock.calls) {
      expect(name).toBe('finished_paperwork');
      expect(args.p_organization_id).toBe('shop');
    }
  });
  it('reads old machines with missing serials without manufacturing a meter', async () => {
    rpc.mockResolvedValue({
      data: {
        admin: false,
        settings,
        slips: [],
        teams: [],
        members: [],
        items: [],
        equipment: [{ id: 'e', teamId: 't', name: 'Loader' }],
      },
    });
    const machine = (await getDesk('shop')).equipment[0];
    expect(machine.serial).toBe('');
    expect(machine.meter).toBeUndefined();
  });
  it('only supplies the reviewed fingerprint when posting and never transmits raw notes to the Edge function', async () => {
    const review = {
      payer: 'Company A',
      company: 'Test',
      realmId: '9',
      environment: 'sandbox',
      taxStatus: 'Exempt',
      customerMemo: 'Paper WO-106 | Service 2024-12-19 | Forklift | ID 290 | Replaced filter',
      descriptions: [{ id: 'p1', description: 'Part - Filter (each)' }],
      subtotalCents: 9515,
      fingerprint: 'proof',
    };
    invoke
      .mockResolvedValueOnce({ data: { success: true, review } })
      .mockResolvedValue({ data: { success: true, slip: { ...slip, state: 'check' } } });
    expect((await reviewInvoice('shop', slip)).subtotalCents).toBe(9515);
    await exportInvoice('shop', slip, review.fingerprint);
    await checkInvoice('shop', slip);
    expect(invoke.mock.calls.map(([, req]) => [req.body.action, req.body.fingerprint])).toEqual([
      ['paperwork_review', undefined],
      ['paperwork_export', 'proof'],
      ['paperwork_check', undefined],
    ]);
    for (const [name, req] of invoke.mock.calls) {
      expect(name).toBe('quickbooks-export-invoice');
      expect(req.body).toMatchObject({ organizationId: 'shop', id: 'b', revision: 4 });
      expect(req.body).not.toHaveProperty('paper');
    }
  });
  it('keeps original and checked amounts distinct and rejects unverified taxable-line flags', async () => {
    const invoice = {
      id: '7',
      number: 'A7',
      realmId: '9',
      environment: 'sandbox',
      hasTaxableLines: true,
      totalCents: 10000,
      taxCents: 0,
      currentTaxCents: 825,
      currentTotalCents: 10825,
      amountsChanged: true,
      amountsCheckedAt: '2026-12-26T14:12:00Z',
      syncIssue: false,
    };
    const original = { ...slip, state: 'posted', invoice };
    invoke
      .mockResolvedValueOnce({ data: { success: true, slip: original } })
      .mockResolvedValueOnce({
        data: { success: true, slip: { ...original, invoice: { ...invoice, hasTaxableLines: 'true' } } },
      });
    expect((await checkInvoice('shop', slip)).invoice).toEqual(invoice);
    await expect(checkInvoice('shop', slip)).rejects.toThrow('Check the original');
  });
  it('does not display success for another slip or an unverified receipt', async () => {
    for (const item of [{ ...slip, id: 'other' }, { ...slip, state: 'posted' }, null]) {
      invoke.mockResolvedValueOnce({ data: { success: true, slip: item } });
      await expect(checkInvoice('shop', slip)).rejects.toThrow('Check the original');
    }
  });
  it('shows actionable errors and never posts again on a broken reply', async () => {
    invoke
      .mockResolvedValueOnce({ error: { context: new Response(JSON.stringify({ error: 'Refresh the payer.' })) } })
      .mockResolvedValueOnce({ error: { context: new Response('not json') } })
      .mockResolvedValueOnce({ data: { success: true, review: {} } });
    await expect(reviewInvoice('shop', slip)).rejects.toThrow('Refresh the payer.');
    await expect(exportInvoice('shop', slip, 'proof')).rejects.toThrow('Check the original');
    await expect(reviewInvoice('shop', slip)).rejects.toThrow('Cannot verify');
    expect(invoke).toHaveBeenCalledTimes(3);
  });
});
