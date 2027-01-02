import { beforeEach, describe, expect, it, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { exportShop } from './exportShop';
import { reviewCsv } from './importRows';
import { servicePdf } from './servicePdf';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), json: vi.fn(), blob: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock('@/utils/exportUtils', async importOriginal => ({
  ...await importOriginal<typeof import('@/utils/exportUtils')>(),
  downloadJson: mocks.json, downloadBlob: mocks.blob,
}));

beforeEach(() => { vi.clearAllMocks(); });

describe('CSV validation', () => {
  it('handles BOMs, quotes, aliases, ignored fields and literal identifiers', async () => {
    const review = await reviewCsv('parts', '\ufeffPart Name,Part Number,Qty,Unit Cost,Other\r\n"Pump, small",001,0,"$1,233.12",ignored');
    expect(review).toEqual({
      rows: [{ name: 'Pump, small', sku: '001', quantity_on_hand: 0, default_unit_cost: 1233.12 }],
      ignored: ['Other'], errors: [],
    });
    const contacts = await reviewCsv('customers', 'Company;Phone Number;E-mail\n Fuel ;+12025555555;a@example.com');
    expect(contacts.rows[0]).toEqual({ name: 'Fuel', phone: '+12025555555', email: 'a@example.com' });
  });

  it.each(['name,SKU,part number\nA,B,C', 'name,stock\nA,-2', 'name,cost\nA,1.444',
    'stock\n5', 'name,stock\n"bad,5', 'name,stock\nA,2,3', 'name\n' + 'A\n'.repeat(501)])(
    'blocks ambiguous, malformed and oversized input %#', async value => {
      const parsed = await reviewCsv('parts', value);
      expect(parsed.errors.length).toBeGreaterThan(0);
    });

  it('identifies invalid contact rows before submission', async () => {
    const parsed = await reviewCsv('customers', 'name,email\nJohn,john@example.com\nAlex,broken');
    expect(parsed.errors).toEqual(['Row 3 - Check the email address.']);
  });
});

describe('shop export', () => {
  const pull = (csv: boolean) => exportShop('shop', csv, new AbortController().signal, vi.fn());
  it('uses the last ID to continue a section and includes counts', async () => {
    const first = Array.from({ length: 250 }, (_, i) => ({ id: String(i) }));
    mocks.rpc.mockImplementation((_, args) => ({
      abortSignal: async () => ({
        data: args.p_section !== 'customers' ? [] : args.p_after ? [{ id: 'last' }] : first,
      }),
    }));
    await pull(false);
    expect(mocks.rpc).toHaveBeenCalledWith('export_shop_page', { p_org: 'shop', p_section: 'customers', p_after: { id: '249' } });
    const [output] = mocks.json.mock.calls[0];
    expect(output.counts.customers).toBe(251);
    expect(output.records.customers.at(-1)).toEqual({ id: 'last' });
    expect(Object.keys(output.counts)).toHaveLength(40);
  });

  it('writes a manifest and protects spreadsheet cells in the ZIP', async () => {
    mocks.rpc.mockReturnValue({ abortSignal: async () => ({ data: [{ id: 'one', name: '=2+2', nested: ['a', 'b'] }] }) });
    await pull(true);
    const file: Blob = mocks.blob.mock.calls[0][0];
    const bytes = await file.arrayBuffer();
    const archive = unzipSync(new Uint8Array(bytes));
    expect(JSON.parse(strFromU8(archive['manifest.json'])).counts.equipment).toBe(1);
    expect(strFromU8(archive['equipment.csv'])).toContain('"\'=2+2"');
  });

  it('never saves a partial export on errors or cancellation', async () => {
    mocks.rpc.mockReturnValue({ abortSignal: async () => ({ error: new Error('access changed') }) });
    await expect(pull(false)).rejects.toThrow('access changed');
    const controller = new AbortController();
    controller.abort();
    await expect(exportShop('shop', true, controller.signal, vi.fn())).rejects.toThrow();
    expect(mocks.json).not.toHaveBeenCalled();
    expect(mocks.blob).not.toHaveBeenCalled();
  });
});

describe('service documents', () => {
  const job = {
    date: '2026-10-01', opened: '2026-09-30', priority: 'medium', reference: '00112233', labor: 2.5,
    pm: true, inspected: true, checkedAt: '2026-10-01', shared: false, hours: 342,
    parts: [{ sku: 'PART-ONE', quantity: 2 }], notes: 'SECRET', checklist: [
      { title: 'Oil', section: 'Engine', condition: '2', notes: 'SECRET' },
    ],
  };
  const input = { shop: 'Shop', make: 'Make', model: 'X', ending: '0001', jobs: [job] };

  it('prints PM findings without raw notes, rates or parts on the standalone checklist', () => {
    const output = servicePdf('pm-checklist', input, []).output();
    expect(output).toContain('Adjusted');
    expect(output).not.toMatch(/SECRET|PART-ONE|Total order labor/);
    expect(servicePdf('work-order', input, []).output()).toContain('Total order labor');
  });

  it('paginates long histories and numbers the final page', () => {
    const pdf = servicePdf('service-history', { ...input, jobs: Array(37).fill({ ...job, checklist: null }) }, []);
    const n = pdf.getNumberOfPages();
    expect(n).toBeGreaterThan(2);
    expect(pdf.output()).toContain('Page ' + n + ' of ' + n);
  });
});
