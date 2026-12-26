import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Desk, InvoiceReview, PaperLine, Slip } from './contract';
import {
  checkInvoice,
  commitSlip,
  exportInvoice,
  getDesk,
  issueStock,
  reverseStock,
  reviewInvoice,
  saveSlip,
} from './api';
import { useSlipDraft } from './useSlipDraft';
import { counted, findMatches, newSlip, readiness, summarize } from './model';
import FinishedPaperwork from './FinishedPaperwork';

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'org' } }),
}));
vi.mock('@/contexts/useUser', () => ({ useUser: () => ({ currentUser: { id: 'clerk' } }) }));
vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({ formatDateTime: (date: string) => date }),
}));
vi.mock('./api', () => ({
  getDesk: vi.fn(),
  saveSlip: vi.fn(),
  reviewInvoice: vi.fn(),
  exportInvoice: vi.fn(),
  commitSlip: vi.fn(),
  issueStock: vi.fn(),
  reverseStock: vi.fn(),
  checkInvoice: vi.fn(),
}));

const labor: PaperLine = {
  id: 'l1',
  kind: 'labor',
  description: 'Service',
  quantity: 45,
  unit: 'min',
  priceCents: 11000,
  priceSource: 'shop',
  usage: 'none',
};
const part: PaperLine = {
  id: 'p1',
  kind: 'part',
  description: 'Filter',
  quantity: 1,
  unit: 'each',
  stockQuantity: 1,
  itemId: 'filter',
  source: 'Shop',
  priceCents: 1265,
  priceSource: 'shop',
  usage: 'stock',
};
const movement = { itemId: 'filter', before: 3, after: 2, lineId: part.id };
const review: InvoiceReview = {
  fingerprint: 'checked',
  payer: 'Customer account',
  company: 'Demo ledger',
  realmId: 'demo',
  environment: 'sandbox',
  taxStatus: 'Exempt',
  subtotalCents: 9515,
};
function fixture(): Slip {
  return {
    id: 'first',
    revision: 1,
    state: 'draft',
    paper: {
      reference: 'WO-106',
      customer: 'Repair shop',
      equipment: 'Forklift',
      serial: '290',
      author: 'JJ',
      teamId: 'shop',
      equipmentId: 'lift',
      notes: 'Service completed',
      serviceDate: '2024-12-19',
      invoiceDate: '2024-12-20',
      dueDate: '2025-01-20',
      holds: [],
      disposition: 'invoice',
      lines: [labor, part],
      approvedCents: 9515,
    },
  };
}
function desk(...slips: Slip[]): Desk {
  return {
    slips,
    admin: false,
    settings: {
      enabled: true,
      grants: [],
      reviewer: 'reviewer',
      laborCents: 11000,
      units: [{ itemId: 'filter', unit: 'each', countUnit: 'each', factor: 1, priceCents: 1265 }],
    },
    members: [{ id: 'reviewer', name: 'Ali' }],
    grant: { userId: 'clerk', teamIds: ['shop'], createEquipment: true, issueStock: true, invoice: true },
    teams: [{ id: 'shop', name: 'Repair shop', payer: 'Customer account' }],
    equipment: [
      { id: 'lift', teamId: 'shop', name: 'Forklift', model: 'T40', manufacturer: 'Acme', serial: '290' },
    ],
    items: [{ id: 'filter', sku: 'F1', name: 'Filter', location: 'Shop', available: 3 }],
  };
}
function open(...slips: Slip[]) {
  renderDesk(desk(...slips));
}
function renderDesk(data: Desk) {
  const { slips } = data;
  vi.mocked(getDesk).mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <MemoryRouter initialEntries={[slips.length ? '/?slip=' + slips[0].id : '/']}>
      <QueryClientProvider client={client}>
        <FinishedPaperwork />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}
const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(saveSlip).mockImplementation(async (_org, id, revision, paper) => ({
    id,
    paper,
    revision: revision + 1,
    state: paper.holds.length ? 'held' : 'draft',
  }));
  vi.mocked(reviewInvoice).mockResolvedValue(review);
});
afterEach(cleanup);

describe('Finished paperwork desk', () => {
  it('preserves the search and filter when returning from a saved slip', async () => {
    const s = fixture();
    s.state = 'held';
    s.paper.holds = ['Missing PO'];
    s.paper.notes = 'Vendor reference HQ-7721';
    open(s);
    await click(/My stack/);
    await click(/Held · 1/);
    change('Search paperwork', 'HQ-7721');
    await click(/WO-106/);
    await click(/My stack/);
    expect(await screen.findByLabelText('Search paperwork')).toHaveValue('HQ-7721');
    expect(screen.getByRole('button', { name: /Held · 1/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('builds QA-26B by hand with 45 minutes, one gallon and documented supplies, then cancels safely', async () => {
    const data = desk();
    data.settings.laborCents = 9600;
    data.settings.units = [{ itemId: 'oil', unit: 'gal', factor: 1, countUnit: 'gal', priceCents: 1840 }];
    data.items = [{ id: 'oil', sku: 'OIL-1', name: 'Oil', location: 'Bay', available: 24 }];
    renderDesk(data);
    await click('New slip');
    change('Paper number', 'QA-26B');
    change('Service date', '2024-12-25');
    change('Customer as written', 'Repair shop');
    change('Serial, PIN or unit as written', '290');
    change('Customer team', 'shop');
    await click(/Exact serial/);
    await click('Labor');
    change('Minutes', '45');
    await click('Part');
    change('Inventory item and source', 'oil');
    await click('Supplies');
    fireEvent.change(screen.getAllByLabelText('Description')[2], { target: { value: 'Shop supplies' } });
    change('Selling price per unit ($)', '4.75');
    change('Invoice date', '2024-12-26');
    change('Due date', '2025-01-26');
    change('Approved subtotal before tax ($)', '95.15');
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    change('Approval or review evidence', 'Approved on QA-26B');
    await click('Review invoice');
    const dialog = within(await screen.findByRole('dialog'));
    for (const amount of ['$72.00', '$18.40', '$4.75', '$95.15', '24 → 23 gal']) {
      expect(dialog.getByText(amount)).toBeInTheDocument();
    }
    expect(vi.mocked(reviewInvoice).mock.calls[0][1].paper.performerId).toBeUndefined();
    await click('Back to slip');
    expect(issueStock).not.toHaveBeenCalled();
    expect(commitSlip).not.toHaveBeenCalled();
    expect(exportInvoice).not.toHaveBeenCalled();
  });
  it('never picks the first unit when a part has different sales and count quantities', async () => {
    const data = desk(fixture());
    data.settings.units.push({ ...data.settings.units[0], unit: 'pair', factor: 2, priceCents: 2530 });
    renderDesk(data);
    await screen.findByLabelText('Inventory item and source');
    change('Inventory item and source', '');
    change('Inventory item and source', 'filter');
    expect(screen.getByLabelText('Stock unit on paper')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    change('Stock unit on paper', 'pair');
    expect(screen.getByText(/1 pair = 2 each/)).toBeInTheDocument();
    expect(screen.getByText(/Line total \$25.30/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
  });
  it('keeps the previous approval limit and blocks review if edits have fractional cents', async () => {
    const s = fixture();
    s.paper.ceilingCents = 9700;
    open(s);
    await screen.findByLabelText('Approval limit with tax ($)');
    change('Approval limit with tax ($)', '97.905');
    expect(screen.getByText(/Amount not saved/)).toBeInTheDocument();
    await click('Review invoice');
    expect(reviewInvoice).not.toHaveBeenCalled();
    expect(saveSlip).not.toHaveBeenCalled();
    change('Approval limit with tax ($)', '97.90');
    await click('Review invoice');
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/Limit including tax · \$97.90/)).toBeInTheDocument();
  });
  it('keeps a saved hold until the clerk supplies evidence and deliberately clears it', async () => {
    const s = fixture();
    s.paper.holds = ['Missing PO'];
    s.state = 'held';
    open(s);
    const hold = await screen.findByLabelText('Missing PO');
    fireEvent.click(hold);
    expect(hold).toBeChecked();
    expect(screen.getByText(/Enter what resolved/)).toBeInTheDocument();
    change('What needs checking or what resolved it?', 'PO 515 supplied');
    fireEvent.click(hold);
    expect(hold).not.toBeChecked();
    await click('Save & next');
    expect(saveSlip).toHaveBeenLastCalledWith(
      'org',
      s.id,
      1,
      expect.objectContaining({ holds: [], reviewNote: 'PO 515 supplied' }),
    );
  });
  it('can enter a missing machine without inventing a serial, performer or service checklist', async () => {
    open();
    await click('New slip');
    change('Machine as written', 'Spare forklift');
    change('Serial, PIN or unit as written', 'forklift #3');
    change('Customer team', 'shop');
    await click('Add missing equipment');
    expect(screen.getByLabelText('Verified serial or PIN')).toHaveValue('');
    change('Verified serial or PIN', 'ACME-293');
    change('Manufacturer', 'Acme');
    change('Model', 'F21');
    change('Location', 'West yard');
    await click('Save & next');
    const paper = vi.mocked(saveSlip).mock.calls.at(-1)?.[3];
    expect(paper?.newEquipment).toMatchObject({ name: 'Spare forklift', serial: 'ACME-293' });
    expect(paper?.performerId).toBeUndefined();
    expect(commitSlip).not.toHaveBeenCalled();
  });
  it('saves just the original wording and resumes even without a team, reference or machine', async () => {
    open();
    await click('New slip');
    change('Service and parts notes', 'Unclear ticket, call with questions');
    await waitFor(() =>
      expect(saveSlip).toHaveBeenCalledWith(
        'org',
        expect.any(String),
        0,
        expect.objectContaining({ notes: 'Unclear ticket, call with questions', reference: '', lines: [] }),
      ),
    );
    await click(/My stack/);
    await click(/Missing paper number/);
    expect(screen.getByLabelText('Service and parts notes')).toHaveValue('Unclear ticket, call with questions');
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    expect(commitSlip).not.toHaveBeenCalled();
  });

  it('serializes revisions and never replaces typing that arrives during a save', async () => {
    const initial = newSlip();
    const saved = vi.fn();
    let resolveFirst!: (slip: Slip) => void;
    vi.mocked(saveSlip).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
    );
    const { result } = renderHook(() => useSlipDraft('org', initial, saved));
    act(() => result.current.patch({ notes: 'first' }));
    const first = result.current.flush();
    act(() => result.current.patch({ notes: 'second' }));
    const second = result.current.flush();
    expect(saveSlip).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveFirst({ ...initial, revision: 1, paper: { ...initial.paper, notes: 'first' } });
      await Promise.all([first, second]);
    });
    expect(saveSlip).toHaveBeenCalledTimes(2);
    expect(saveSlip).toHaveBeenLastCalledWith('org', initial.id, 1, expect.objectContaining({ notes: 'second' }));
    expect(result.current.slip.revision).toBe(2);
    expect(result.current.slip.paper.notes).toBe('second');
    expect(result.current.dirty).toBe(false);
  });

  it('keeps unsaved notes on screen when save and next fails, then retries with the same ID', async () => {
    vi.mocked(saveSlip).mockRejectedValueOnce(new Error('Network interrupted'));
    open();
    await click('New slip');
    change('Service and parts notes', 'Check tax');
    await click('Save & next');
    await screen.findByRole('button', { name: 'Retry save' });
    expect(screen.getByLabelText('Service and parts notes')).toHaveValue('Check tax');
    await click('Retry save');
    await waitFor(() => expect(screen.queryByText('Retry save')).not.toBeInTheDocument());
    const calls = vi.mocked(saveSlip).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(calls[1]);
  });

  it('matches duplicate references after trimming and folding case', async () => {
    open(fixture(), { ...fixture(), id: 'other', paper: { ...fixture().paper, reference: 'WO-222' } });
    await screen.findByLabelText('Paper number');
    change('Paper number', ' wo-222 ');
    expect(screen.getByRole('button', { name: 'Open original' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    expect(reviewInvoice).not.toHaveBeenCalled();
  });

  it('keeps a held slip unbilled and records only confirmed stock once', async () => {
    const initial = fixture();
    initial.paper.lines = [{ ...part, priceCents: null, priceSource: '' }];
    open(initial);
    await screen.findByLabelText('Paper number');
    fireEvent.click(screen.getByText('Set aside for review'));
    fireEvent.click(screen.getByLabelText('Missing PO'));
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    vi.mocked(issueStock).mockImplementation(async (_org, slip) => ({
      ...slip,
      moves: [movement],
      workOrderId: 'order',
    }));
    await click('Review stock only');
    expect(await screen.findByText(/Billing stays on hold/)).toBeInTheDocument();
    expect(issueStock).not.toHaveBeenCalled();
    await click('Record verified usage');
    await screen.findByText('Stock recorded');
    expect(issueStock).toHaveBeenCalledWith('org', expect.objectContaining({ state: 'held' }));
    expect(screen.getByLabelText('Inventory item and source')).toBeDisabled();
    expect(screen.queryByText('Review stock only')).not.toBeInTheDocument();
    expect(exportInvoice).not.toHaveBeenCalled();
  });

  it('corrects a held issue only after the return counts and reason are confirmed', async () => {
    const held: Slip = { ...fixture(), state: 'held', workOrderId: 'order', moves: [movement] };
    held.paper.holds = ['Missing PO'];
    vi.mocked(reverseStock).mockResolvedValue({
      ...held,
      revision: 2,
      moves: [],
      corrections: [
        { at: '2024-12-20T12:15:00Z', reason: 'Wrong bin', moves: [{ ...movement, before: 2, after: 3 }] },
      ],
    });
    open(held);
    await click('Correct recorded stock');
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(/Return 1 each/)).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Reverse stock usage' })).toBeDisabled();
    expect(reverseStock).not.toHaveBeenCalled();
    change('Reason for the correction', 'Wrong bin');
    await click('Reverse stock usage');
    expect(await screen.findByText(/Stock usage reversed/)).toBeInTheDocument();
    expect(reverseStock).toHaveBeenCalledWith('org', held, 'Wrong bin');
    expect(screen.getByText('Wrong bin')).toBeInTheDocument();
    expect(screen.getByLabelText('Paper number')).toBeDisabled();
    expect(screen.getByLabelText('Inventory item and source')).toBeEnabled();
    expect(screen.queryByText('Correct recorded stock')).not.toBeInTheDocument();
    expect(exportInvoice).not.toHaveBeenCalled();
  });

  it('requires review of payer, company and exact charges before export, then checks the original request', async () => {
    const initial = fixture();
    const pending: Slip = { ...initial, state: 'check', moves: [movement], workOrderId: 'recorded' };
    open(initial);
    vi.mocked(exportInvoice).mockResolvedValue(pending);
    vi.mocked(checkInvoice).mockResolvedValue({
      ...pending,
      state: 'posted',
      invoice: {
        id: 'invoice',
        number: '1004',
        realmId: 'demo',
        totalCents: 9515,
        taxCents: 0,
        environment: 'sandbox',
      },
    });
    await click('Review invoice');
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Customer account')).toBeInTheDocument();
    expect(dialog.getByText(/Demo ledger/)).toBeInTheDocument();
    expect(dialog.getByText('sandbox')).toBeInTheDocument();
    expect(dialog.getByText('$95.15')).toBeInTheDocument();
    expect(dialog.getByText('3 → 2 each')).toBeInTheDocument();
    expect(commitSlip).not.toHaveBeenCalled();
    expect(exportInvoice).not.toHaveBeenCalled();
    vi.mocked(getDesk).mockResolvedValue(desk(pending));
    await click('Create unsent invoice & record usage');
    await screen.findByText('Check the original request');
    expect(exportInvoice).toHaveBeenCalledWith('org', initial, 'checked');
    expect(screen.queryByText('Review invoice')).not.toBeInTheDocument();
    await click('Check original request');
    expect(await screen.findByText(/Invoice 1004/)).toBeInTheDocument();
    expect(checkInvoice).toHaveBeenCalledWith('org', pending);
    expect(exportInvoice).toHaveBeenCalledTimes(1);
    expect(issueStock).not.toHaveBeenCalled();
  });

  it('blocks creation when the provider subtotal differs by a cent', async () => {
    vi.mocked(reviewInvoice).mockResolvedValue({ ...review, subtotalCents: 9514 });
    open(fixture());
    await click('Review invoice');
    expect(await screen.findByText(/reviewed total changed/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create unsent invoice/ })).toBeDisabled();
  });

  it('confirms no-charge service and usage independently from QuickBooks', async () => {
    open(fixture());
    await screen.findByLabelText('Customer billing');
    change('Customer billing', 'internal');
    vi.mocked(commitSlip).mockImplementation(async (_org, slip) => ({
      ...slip,
      state: 'internal',
      moves: [movement],
    }));
    await click('Review usage and service');
    expect(await screen.findByText(/No QuickBooks invoice/)).toBeInTheDocument();
    await click('Record service and usage');
    expect(await screen.findByText(/No new customer invoice/)).toBeInTheDocument();
    expect(commitSlip).toHaveBeenCalledTimes(1);
    expect(reviewInvoice).not.toHaveBeenCalled();
    expect(exportInvoice).not.toHaveBeenCalled();
  });
});

describe('Paper checks', () => {
  it('asks for evidence when the customer matches neither team nor payer', () => {
    const s = fixture();
    s.paper.customer = 'Another business';
    expect(readiness(s, desk()).join(' ')).toContain('differs from the billing customer');
    s.paper.reviewNote = 'Verified trade name on PO 234';
    expect(readiness(s, desk())).toEqual([]);
  });

  it.each(['Equipment match', 'Parts or stock', 'Service date', 'Possible duplicate'])(
    'blocks an unresolved %s hold from moving stock',
    (reason) => {
      const s = fixture();
      s.paper.holds = [reason];
      expect(readiness(s, desk(), true).join(' ')).toContain('before recording usage');
    },
  );
  it('names only missing machine fields, keeping a supplied serial out of the reminder', () => {
    const s = fixture();
    s.paper.equipmentId = undefined;
    s.paper.newEquipment = {
      name: 'Spare',
      manufacturer: 'Acme',
      model: 'T41',
      serial: 'verified-291',
      location: ' ',
    };
    expect(readiness(s, desk())).toEqual(['Enter the new machine’s location.']);
    s.paper.newEquipment.model = '';
    expect(readiness(s, desk())).toEqual(['Enter the new machine’s model and location.']);
  });
  it('allows invoicing the newly created machine after verified usage without taking stock twice', () => {
    const s = fixture();
    s.paper.equipmentId = undefined;
    s.paper.newEquipment = { ...desk().equipment[0], location: 'Customer site' };
    expect(readiness(s, desk())).toContain('A machine already has this serial. Check the match before adding it.');
    s.workOrderId = 'visit';
    s.moves = [movement];
    expect(readiness(s, desk())).toEqual([]);
  });
  it('prevents attaching another paper to the same completed visit', () => {
    const s = fixture();
    s.paper.workOrderId = 'old-job';
    const other = fixture();
    other.id = 'different';
    other.paper.reference = 'WO-107';
    other.workOrderId = 'old-job';
    expect(readiness(s, desk(other))).toContain('Open the existing paper or check the reference.');
  });
  it('only accepts a prior movement on the same completed visit', () => {
    const s = fixture();
    const d = desk();
    s.paper.lines = [labor, { ...part, usage: 'prior', priorId: 'transaction' }];
    s.paper.workOrderId = 'visit';
    d.jobs = [{ id: 'visit', equipmentId: 'lift', title: 'Repair', serviceDate: s.paper.serviceDate }];
    d.priorIssues = [
      {
        id: 'transaction',
        itemId: 'filter',
        source: 'Shop',
        quantity: 1,
        reference: 'prior',
        workOrderId: 'elsewhere',
      },
    ];
    expect(readiness(s, d)).toContain('Match the previous stock issue to this completed visit.');
    d.priorIssues[0].workOrderId = 'visit';
    expect(readiness(s, d)).toEqual([]);
  });
  it('avoids guessing partial serials or matching equipment from other teams', () => {
    const data = desk();
    data.equipment.push({ ...data.equipment[0], id: 'other', teamId: 'other' });
    const p = { ...fixture().paper, serial: '90' };
    expect(findMatches(data, p, p.serial)).toEqual([expect.objectContaining({ exact: false, partial: true })]);
  });
  it('validates aggregate usage across lines and leaves fractional count units unresolved', () => {
    const s = fixture();
    s.paper.lines = [part, { ...part, id: 'p2', quantity: 3, stockQuantity: 3 }];
    expect(counted(0.25, 4)).toBe(1);
    expect(counted(0.25, 1)).toBeUndefined();
    expect(readiness(s, desk())).toContain('There is not enough stock at this location.');
  });
  it('requires documented prices and checks both approval values in cents', () => {
    const s = fixture();
    expect(summarize(s.paper)).toEqual({ cents: 9515, missing: 0, difference: 0 });
    s.paper.lines = [{ ...labor, priceSource: 'paper' }, part];
    s.paper.approvedCents = 9514;
    s.paper.ceilingCents = 9514;
    expect(readiness(s, desk())).toEqual(
      expect.arrayContaining([
        'Record where each manual price or waiver was approved.',
        'Match the approved pre-tax subtotal.',
        'This exceeds the approval limit.',
      ]),
    );
  });
});
