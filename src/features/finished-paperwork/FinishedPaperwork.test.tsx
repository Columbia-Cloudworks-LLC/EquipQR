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
  hasAccess,
  issueStock,
  matchPapers,
  resolveScope,
  reverseStock,
  reviewInvoice,
  saveSlip,
} from './api';
import { useSlipDraft } from './useSlipDraft';
import { dispatchProposal, paymentTerms } from './dispatch';
import { parsePapers } from './importPaper';
import { shopSuggestion } from './proposal';
import { counted, findMatches, newSlip, percentageAmount, proposedCharges, readiness, summarize } from './model';
import FinishedPaperwork from './FinishedPaperwork';

vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'org' } }),
}));
vi.mock('@/contexts/useUser', () => ({ useUser: () => ({ currentUser: { id: 'clerk' } }) }));
vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({ formatDateTime: (date: string) => date }),
}));
vi.mock('./api', () => ({
  getDesk: vi.fn(),
  hasAccess: vi.fn(),
  saveSlip: vi.fn(),
  reviewInvoice: vi.fn(),
  exportInvoice: vi.fn(),
  commitSlip: vi.fn(),
  issueStock: vi.fn(),
  matchPapers: vi.fn(),
  resolveScope: vi.fn(),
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
  customerMemo: 'Paper WO-106 | Service 2024-12-19 | Forklift | ID 290 | Replaced filter',
  descriptions: [{ id: 'p1', description: 'Part - Filter (each)' }],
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
const click = async (name: string | RegExp) => {
  const button = await screen.findByRole('button', { name });
  await act(async () => {
    fireEvent.click(button);
  });
};
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(hasAccess).mockResolvedValue(true);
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
  it('compares billable minutes, credits and unpriced parts without charging waived stock', () => {
    const { paper } = fixture();
    paper.lines = [labor, { ...part, priceCents: null }, { ...part, waived: true }, { ...part, usage: 'restock' },
      { ...part, kind: 'credit', description: 'Core', usage: 'none' }];
    expect(proposedCharges(paper)).toEqual([
      { description: 'Service', quantity: 0.75, cents: 11000 },
      { description: 'Filter', quantity: 1, cents: null },
      { description: 'Core', quantity: 1, cents: -1265 },
    ]);
  });

  it('lets a clerk flag a changed scope without accepting it or blocking stock review', async () => {
    const slip = fixture();
    slip.paper.workOrderId = 'job';
    slip.approval = { key: 'check', latestRevision: 1, latestState: 'approved', state: 'review',
      reason: 'lines', revision: 1, total: 8250, lines: [{ description: 'Service', quantity: 0.75, cents: 11000 }] };
    const data = desk(slip);
    data.jobs = [{ id: 'job', title: 'Service', equipmentId: 'lift', serviceDate: slip.paper.serviceDate }];
    expect(readiness(slip, data).some(error => error.includes('repair approval'))).toBe(true);
    expect(readiness(slip, data, true).some(error => error.includes('repair approval'))).toBe(false);
    renderDesk(data);
    expect(await screen.findByText(/Added Filter/)).toBeInTheDocument();
    expect(screen.queryByText('Record approval evidence')).not.toBeInTheDocument();
    await click('Set aside for price or approval');
    await waitFor(() => expect(saveSlip).toHaveBeenCalledWith('org', slip.id, 1,
      expect.objectContaining({ holds: ['Price or approval'] })));
    expect(reviewInvoice).not.toHaveBeenCalled();
  });

  it('keeps a name from the paper separate from the person filing it', async () => {
    const slip = fixture();
    open(slip);
    await screen.findByLabelText('Performed by');
    change('Performed by', 'written');
    change('Name on the service record', 'Lee');
    await click('Save & next');
    expect(saveSlip).toHaveBeenCalledWith('org', slip.id, slip.revision,
      expect.objectContaining({ performerName: 'Lee' }));
    expect(vi.mocked(saveSlip).mock.calls[0][3].performerId).toBeUndefined();
  });

  it('documents a separate approval without unlocking the recorded costs', async () => {
    const slip = fixture();
    slip.state = 'ready';
    slip.paper.workOrderId = slip.workOrderId = 'job';
    slip.approval = { key: 'recorded', latestRevision: 1, latestState: 'withdrawn', state: 'review', reason: 'unsigned' };
    const data = desk(slip);
    data.admin = true;
    const evidence = 'Office received approval by email';
    vi.mocked(resolveScope).mockResolvedValue({ ...slip, approval: { ...slip.approval, state: 'resolved' } });
    renderDesk(data);
    await click('Record approval evidence');
    change('Who approved these charges, when, and where is the evidence?', evidence);
    await click('Save approval evidence');
    expect(resolveScope).toHaveBeenCalledWith('org', slip, evidence);
    expect(await screen.findByText('Approval evidence recorded')).toBeInTheDocument();
    expect(screen.getByLabelText('Paper number')).toBeDisabled();
    expect(saveSlip).not.toHaveBeenCalled();
    expect(issueStock).not.toHaveBeenCalled();
  });

  it('checks direct links before requesting a restricted paperwork stack', async () => {
    vi.mocked(hasAccess).mockResolvedValue(false);
    renderDesk(desk());
    expect(await screen.findByText(/ask your shop owner/i)).toBeInTheDocument();
    expect(hasAccess).toHaveBeenCalledWith('org');
    expect(getDesk).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('can retry an interrupted access check before loading paperwork', async () => {
    vi.mocked(hasAccess).mockRejectedValueOnce(new Error('Network'));
    renderDesk(desk());
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not check your paperwork access');
    expect(getDesk).not.toHaveBeenCalled();
    await click('Retry');
    await waitFor(() => expect(getDesk).toHaveBeenCalledWith('org'));
  });

  it('locks recorded charges while allowing a rejected invoice payer to be reconfirmed', async () => {
    const slip = fixture();
    slip.state = 'ready';
    slip.workOrderId = 'original-job';
    slip.failure = 'Provider declined';
    const data = desk(slip);
    vi.mocked(saveSlip).mockImplementationOnce(async (_org, _id, revision, paper) => ({
      ...slip, paper, revision: revision + 1,
    }));
    renderDesk(data);
    expect(await screen.findByLabelText('Paper number')).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Open work order' })).toHaveAttribute('href', '/dashboard/work-orders/original-job');
    await click('Reconfirm payer');
    expect(await screen.findByText(/Payer saved/)).toBeInTheDocument();
    expect(vi.mocked(saveSlip).mock.calls[0][3]).toEqual({
      ...slip.paper, matchEvidence: expect.stringContaining('Customer account'),
    });
  });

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
    s.paper.reviewNote = 'Still waiting for details';
    open(s);
    const hold = await screen.findByLabelText('Missing PO');
    fireEvent.click(hold);
    expect(hold).toBeChecked();
    expect(screen.getByText(/Enter what resolved/)).toBeInTheDocument();
    change('What resolved Missing PO?', 'PO 515 supplied');
    fireEvent.click(hold);
    expect(hold).not.toBeChecked();
    await click('Save & next');
    expect(saveSlip).toHaveBeenLastCalledWith(
      'org',
      s.id,
      1,
      expect.objectContaining({ holds: [], reviewNote: 'Still waiting for details\nResolved Missing PO — PO 515 supplied' }),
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

  it('does not start a second save after leaving a slip with an earlier save in flight', async () => {
    const initial = newSlip();
    const saved = vi.fn();
    let finish!: (slip: Slip) => void;
    vi.mocked(saveSlip).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const { result, unmount } = renderHook(() => useSlipDraft('org', initial, saved));
    act(() => result.current.patch({ notes: 'sent' }));
    const pending = result.current.flush();
    act(() => result.current.patch({ notes: 'discard' }));
    unmount();
    finish({ ...initial, revision: 1 });
    await pending;
    expect(saveSlip).toHaveBeenCalledOnce();
    expect(saved).not.toHaveBeenCalled();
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
  it('requires an approved alias when the customer matches neither team nor payer', () => {
    const s = fixture();
    s.paper.customer = 'Another business';
    expect(readiness(s, desk()).join(' ')).toContain('approved name or alias');
    s.paper.reviewNote = 'Verified trade name on PO 234';
    expect(readiness(s, desk()).join(' ')).toContain('approved name or alias');
    const d = desk();
    d.settings.aliases = [{ name: s.paper.customer, teamId: 'shop', evidence: 'Approved by owner' }];
    expect(readiness(s, d)).toEqual([]);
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

describe('Clerk review after import', () => {
  it('keeps the piece count on a lot, avoids double counting per piece and preserves clerk edits', async () => {
    const s = fixture();
    s.paper.lines = [
      { ...part, usage: 'outside', unit: 'lot', description: 'Vendor lot', includedPieces: '2x mounted tires' },
    ];
    open(s);
    await click('Use included items as description');
    const description = screen.getByLabelText('Description');
    expect(description).toHaveValue('2x mounted tires');
    change('Vendor cost covers', 'each');
    expect(description).toHaveValue('mounted tires');
    expect(screen.getByLabelText('Quantity')).toHaveValue(2);
    change('Vendor cost covers', 'lot');
    expect(description).toHaveValue('2x mounted tires');
    expect(screen.getByLabelText('Quantity')).toHaveValue(1);
    change('Description', 'Custom tire description');
    change('Vendor cost covers', 'each');
    expect(description).toHaveValue('Custom tire description');
  });
  it('requires an explicit visit choice and shows prior stock and billing before committing', async () => {
    const s = fixture();
    const data = desk(s);
    data.jobs = [
      {
        id: 'job',
        equipmentId: 'lift',
        title: 'Previous visit',
        serviceDate: s.paper.serviceDate,
        meter: 2400,
        totalCents: 10400,
      },
    ];
    data.priorIssues = [
      {
        id: 'tx',
        workOrderId: 'job',
        itemId: 'filter',
        quantity: 1,
        source: 'Shop',
        reference: 'WO',
        before: 4,
        after: 3,
      },
    ];
    renderDesk(data);
    expect(await screen.findByText(/Previous visit/)).toBeInTheDocument();
    expect(screen.getByText(/Meter 2400/)).toHaveTextContent('$104.00');
    expect(screen.getByText(/1 taken/)).toHaveTextContent('4 → 3');
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    await click('Use this completed visit');
    expect(screen.getByText(/already used this item/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    change('Inventory action', 'prior');
    change('Inventory item and source', 'filter');
    change('Previous stock issue', 'tx');
    await click('Review invoice');
    expect(await screen.findByText('No stock changes.')).toBeInTheDocument();
    expect(commitSlip).not.toHaveBeenCalled();
  });
  it('puts eligible stock above unavailable visits, without choosing or hiding any record', async () => {
    const s = fixture();
    const data = desk(s);
    const date = { equipmentId: 'lift', serviceDate: s.paper.serviceDate };
    data.jobs = [
      { ...date, id: 'old', title: 'Billed repair', billed: true },
      { ...date, id: 'held', title: 'Reserved repair', reserved: true, reference: 'WO-107' },
      { ...date, id: 'empty', title: 'Used withdrawal' },
      { ...date, id: 'other', title: 'Different quantity' },
      { ...date, id: 'match', title: 'Matching withdrawal' },
      { ...date, id: 'wrong', title: 'Wrong date', serviceDate: '2024-12-18', reference: 'WO-106' },
    ];
    data.priorIssues = data.jobs.map(({ id }) => ({
      id: 'tx-' + id,
      workOrderId: id,
      itemId: 'filter',
      quantity: id === 'other' ? 3 : 1,
      source: 'Shop',
      reference: 'WO',
      eligible: id !== 'empty',
    }));
    renderDesk(data);
    const list = (await screen.findByText(/Matching withdrawal/)).closest('ul');
    if (!list) throw new Error('Missing visit choices');
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveTextContent('Matching withdrawal');
    expect(rows[1]).toHaveTextContent('Different quantity');
    expect(rows[2]).toHaveTextContent('Used withdrawal');
    expect(within(list).getAllByText('Stock available to link')).toHaveLength(2);
    expect(within(list).getAllByRole('button', { name: 'Use this completed visit' })).toHaveLength(3);
    expect(within(list).queryByText('Linked to this paper')).toBeNull();
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    expect(data.jobs[0].id).toBe('old');
    fireEvent.click(within(rows[1]).getByRole('button'));
    const first = within(list).getAllByRole('listitem')[0];
    expect(first).toHaveTextContent('Different quantity');
    expect(first).toHaveTextContent('Linked to this paper');
    expect(issueStock).not.toHaveBeenCalled();
  });
  it('blocks billed jobs and requires evidence for separate work on the same day', async () => {
    const s = fixture();
    const data = desk(s);
    data.jobs = [
      { id: 'job', equipmentId: 'lift', title: 'Oil service', serviceDate: s.paper.serviceDate, billed: true },
    ];
    renderDesk(data);
    await screen.findByText(/Already billed/, { selector: 'p' });
    expect(screen.queryByRole('button', { name: 'Use this completed visit' })).not.toBeInTheDocument();
    await click('This was a separate visit');
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    change('Evidence for a separate visit', 'Confirmed second callout on dispatch 112');
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeEnabled();
  });
  it('reopens a previous imported draft, confirms exact rates and stock suggestions, and leaves posting for review', async () => {
    const s = fixture();
    s.paper.notes = 'Paper · WO-106\nMaterials · 1x Filter\nTime and billing · 45 min shop labor';
    s.paper.lines = [];
    const data = desk(s);
    data.settings.units[0].aliases = ['Filter'];
    renderDesk(data);
    await click('Propose lines from original notes');
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    await click('Confirm 2 shop suggestions');
    expect(screen.getByText('Matches the approved amount.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeEnabled();
    expect(issueStock).not.toHaveBeenCalled();
    expect(exportInvoice).not.toHaveBeenCalled();
  });
  it('confirms only the approved alias group and preserves the distinct unverified name', async () => {
    const first = fixture();
    first.state = 'held';
    first.paper.holds = ['Customer or payer'];
    first.paper.teamId = undefined;
    first.paper.customer = 'Trade name';
    const another = {
      ...first,
      id: 'another',
      paper: { ...first.paper, customer: 'Trade name two', reference: 'other' },
    };
    const data = desk(first, another);
    data.settings.aliases = [{ name: 'Trade name', teamId: 'shop', evidence: 'Checked business record' }];
    vi.mocked(matchPapers).mockResolvedValue(desk(another));
    renderDesk(data);
    await click(/My stack/);
    fireEvent.click(await screen.findByText(/Review customer names/));
    change('How did you verify Customer account?', 'Approved name list, item 14');
    await click('Confirm customer for 1 papers');
    expect(matchPapers).toHaveBeenCalledWith(
      'org',
      'shop',
      [{ id: first.id, revision: 1 }],
      'Approved name list, item 14',
    );
    expect(await screen.findByText(/Customer verified on/)).toBeInTheDocument();
    expect(screen.getByText('Trade name two (1)')).toBeInTheDocument();
  });
  it('reviews only the bill after a service setup failure and leaves recorded stock unchanged', async () => {
    const s = {
      ...fixture(),
      moves: [movement],
      workOrderId: 'job',
      failure: 'Set up the missing Shop Supplies service item.',
    };
    open(s);
    expect(await screen.findByText(/missing Shop Supplies/)).toBeInTheDocument();
    await click('Review billing only');
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Billing only. Recorded stock stays unchanged.')).toBeInTheDocument();
    expect(dialog.getByRole('button', { name: 'Create unsent invoice' })).toBeEnabled();
    expect(issueStock).not.toHaveBeenCalled();
  });
  it('matches unit punctuation separately from serial fragments', () => {
    const d = desk();
    d.equipment[0].name = 'Loader Unit 07';
    const p = { ...fixture().paper, serial: 'Unit #07' };
    expect(findMatches(d, p, p.serial)).toEqual([expect.objectContaining({ unitMatch: true, exact: false })]);
    expect(findMatches(d, p, '#7')).toHaveLength(1);
    expect(findMatches(d, p, '#14')).toHaveLength(0);
  });
  it('refuses shop suggestions on a different truck, ambiguous aliases or prior deductions', () => {
    const d = desk();
    const row = parsePapers('ticket_ref,parts_and_inventory_notes\nT,off Truck 3: 1x Filter', [])[0].paper
      .lines[0];
    d.settings.units[0].aliases = ['Filter'];
    expect(shopSuggestion(row, d)).toBeUndefined();
    d.items[0].location = 'Truck 3';
    expect(shopSuggestion(row, d)).toMatchObject({ itemId: 'filter', stockQuantity: 1, source: 'Truck 3' });
    expect(shopSuggestion({ ...row, priorRequired: true }, d)).toBeUndefined();
    d.items.push({ ...d.items[0], id: 'other' });
    d.settings.units.push({ ...d.settings.units[0], itemId: 'other' });
    expect(shopSuggestion(row, d)).toBeUndefined();
  });
  it('ties the percentage to its explicit base and invalidates stale calculations', () => {
    const s = fixture();
    const charge: PaperLine = {
      id: 'supplies',
      kind: 'supply',
      unit: 'each',
      quantity: 1,
      description: 'Supplies',
      usage: 'none',
      percentBps: 500,
      priceSource: 'paper',
      priceCents: 413,
      base: 'labor',
    };
    s.paper.lines.push(charge);
    expect(percentageAmount(s.paper, charge)).toEqual({ cents: 8250, priceCents: 413 });
    charge.base = 'subtotal';
    expect(percentageAmount(s.paper, charge)).toEqual({ cents: 9515, priceCents: 476 });
    expect(readiness(s, desk()).join(' ')).toContain('percentage base');
  });
});

describe('Desk records and review state', () => {
  it('uses current synchronized status and dates for a paid invoice', async () => {
    const s: Slip = {
      ...fixture(),
      state: 'posted',
      invoice: {
        id: 'verified',
        number: '123',
        totalCents: 9515,
        taxCents: 0,
        realmId: 'account',
        environment: 'sandbox',
        status: 'paid',
        balanceCents: 0,
        payer: 'Parts Co',
        lastCheck: '2026-12-22T10:00:00Z',
        lastChange: '2026-12-20T10:00:00Z',
        sentAt: '2026-12-18T10:00:00Z',
        paidAt: '2026-12-20T10:00:00Z',
      },
    };
    open(s);
    expect(await screen.findByText(/Paid · Parts Co · Balance/)).toHaveTextContent('$0.00');
    expect(screen.getByText(/QuickBooks checked/)).toHaveTextContent('2026-12-22');
    expect(screen.getByText(/Last change/)).toHaveTextContent('2026-12-20');
    expect(screen.queryByText(/unsent|No email sent/i)).not.toBeInTheDocument();
    await click(/My stack/);
    expect(await screen.findByRole('button', { name: /WO-106/ })).toHaveTextContent('Paid');
    expect(screen.queryByText('Created unsent')).not.toBeInTheDocument();
  });
  it('keeps an existing visit reserved by this paper available after reload', () => {
    const s = fixture();
    const d = desk(s);
    s.paper.workOrderId = 'visit';
    d.jobs = [
      {
        id: 'visit',
        equipmentId: 'lift',
        reference: s.paper.reference,
        title: 'Repairs',
        serviceDate: s.paper.serviceDate,
        reserved: true,
      },
    ];
    expect(readiness(s, d)).toEqual([]);
    d.jobs[0].reference = 'Other slip';
    expect(readiness(s, d).join(' ')).toContain('reserved');
  });
  it('uses the invoice date to calculate only explicitly requested terms', async () => {
    const s = fixture();
    s.paper.source = { labor_and_billing_notes: 'Shop labor. Net 30 terms.' };
    s.paper.invoiceDate = '2024-12-22';
    s.paper.dueDate = undefined;
    open(s);
    await click('Use Net 30 from paper');
    expect(screen.getByLabelText('Due date')).toHaveValue('2025-01-21');
  });
  it('offers Net 30 from a matching owner record on older slips', async () => {
    const s = fixture();
    s.paper.dueDate = undefined;
    const d = desk(s);
    d.settings.confirmations = [{ reference: s.paper.reference, note: 'Net 30 approved' }];
    renderDesk(d);
    await click('Use Net 30 approved by owner');
    expect(screen.getByLabelText('Due date')).toHaveValue('2025-01-19');
  });
  it('requires an explicit return record and a matching part before applying a credit', () => {
    const s = fixture();
    const credit: PaperLine = {
      id: 'c',
      kind: 'credit',
      usage: 'none',
      unit: 'each',
      description: 'Return',
      priceSource: 'paper',
      priceCents: 2000,
      quantity: 1,
    };
    s.paper.lines.push(credit);
    s.paper.reviewNote = 'Return ticket approved';
    expect(readiness(s, desk()).join(' ')).toContain('returned core');
    credit.evidence = 'Return 17 matched Filter';
    expect(readiness(s, desk()).join(' ')).toContain('matching part');
    credit.priceCents = 1000;
    s.paper.approvedCents = 8515;
    expect(readiness(s, desk())).toEqual([]);
    expect(summarize(s.paper).cents).toBe(8515);
  });
  it('requires source evidence for older withdrawals with no recorded bin', () => {
    const s = fixture();
    const d = desk();
    s.paper.workOrderId = 'visit';
    d.jobs = [{ id: 'visit', equipmentId: 'lift', title: 'Repair', serviceDate: s.paper.serviceDate }];
    d.priorIssues = [
      {
        id: 'tx',
        workOrderId: 'visit',
        itemId: 'filter',
        source: 'Shop',
        sourceVerified: false,
        reference: 'invoice',
        quantity: 1,
      },
    ];
    const prior: PaperLine = { ...part, usage: 'prior', priorRequired: true, priorId: 'tx' };
    s.paper.lines = [labor, prior];
    expect(readiness(s, d).join(' ')).toContain('original issue location');
    prior.evidence = 'Bin proof · receiving log 890';
    expect(readiness(s, d)).toEqual([]);
  });
});

describe('Dispatch review', () => {
  function sample() {
    const s = fixture();
    s.state = 'held';
    s.paper.holds = ['Service date'];
    s.paper.source = { service_date: 'Dec 19', serial_or_unit_id: 'Unit #07' };
    s.paper.serial = 'Unit #07';
    s.paper.serviceDate = '';
    s.paper.teamId = undefined;
    s.paper.equipmentId = undefined;
    s.paper.dueDate = undefined;
    const data = desk(s);
    data.equipment[0].name = 'Forklift Unit 07';
    data.settings.confirmations = [
      { reference: s.paper.reference, note: 'Dispatch WO-106 confirms 2024-12-19, unit 07. Net 30 approved.' },
    ];
    data.jobs = [{ id: 'visit', equipmentId: 'lift', title: 'Earlier visit', serviceDate: '2024-12-19' }];
    return { s, data };
  }
  it('shows the proposed details and waits for separate confirmation of the job and hold', async () => {
    const { s, data } = sample();
    renderDesk(data);
    await screen.findByText('Service date · 2024-12-19');
    expect(screen.getByLabelText('Service date')).toHaveValue('');
    expect(screen.getByText('Net 30 · Invoice 2024-12-20 · Due 2025-01-19')).toBeInTheDocument();
    await click('Use dispatch details');
    expect(screen.getByLabelText('Service date')).toHaveValue('2024-12-19');
    expect(screen.getByLabelText('Customer team')).toHaveValue('shop');
    expect(screen.getByLabelText('Due date')).toHaveValue('2025-01-19');
    expect(screen.getByLabelText('Service date needs checking')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Use this completed visit' })).toBeInTheDocument();
    expect(screen.queryByText('Linked to this paper')).not.toBeInTheDocument();
    await click('Save & next');
    const updated = vi.mocked(saveSlip).mock.calls.at(-1)?.[3];
    expect(updated).toMatchObject({ holds: ['Service date'], reference: s.paper.reference, equipmentId: 'lift' });
    expect(updated?.workOrderId).toBeUndefined();
    expect(updated?.matchEvidence).toContain('Dispatch WO-106');
    expect(issueStock).not.toHaveBeenCalled();
    expect(commitSlip).not.toHaveBeenCalled();
    expect(exportInvoice).not.toHaveBeenCalled();
  });
  it('does not overwrite existing values or choose between duplicate units, conflicting dates and payment terms', () => {
    const { s, data } = sample();
    const terms = dispatchProposal(data, s.paper, '2025-01-01', true);
    expect(terms.fields).toEqual({ dueDate: '2025-01-19' });
    data.equipment.push({ ...data.equipment[0], id: 'second' });
    s.paper.source = { service_date: 'Dec 18', labor_and_billing_notes: 'Net 45' };
    expect(paymentTerms(data, s.paper)).toEqual({});
    expect(dispatchProposal(data, s.paper, '2025-01-01', false).fields).toEqual({});
    s.paper = { ...fixture().paper, teamId: 'existing', equipmentId: 'saved', dueDate: '2025-02-01' };
    expect(dispatchProposal(data, s.paper, '2025-01-01', false).fields).toEqual({});
  });
  it('rejects a conflicting serial and a repeated date or unit in owner evidence', () => {
    const { s, data } = sample();
    s.paper.source = { serial_or_unit_id: 'Unit 07 / PIN: Z99999' };
    const candidate = dispatchProposal(data, s.paper, '2025-01-01', false);
    expect(candidate.fields.equipmentId).toBeUndefined();
    expect(candidate.fields.serviceDate).toBe('2024-12-19');
    data.settings.confirmations = [
      {
        reference: s.paper.reference,
        note: 'Dispatch WO-106 confirms 2024-12-19, unit 07. Other unit 08 on 2024-12-20.',
      },
    ];
    expect(dispatchProposal(data, s.paper, '2025-01-01', false).labels).toEqual([]);
  });
  it('only offers a prior match on one eligible original issue and never takes it from stock', async () => {
    const s = fixture();
    s.paper.workOrderId = 'visit';
    s.paper.lines = [
      {
        ...part,
        evidence: '1x Filter, already issued',
        needsReview: true,
        usage: 'prior',
        priorRequired: true,
        itemId: undefined,
        stockQuantity: undefined,
        priceCents: null,
      },
    ];
    const d = desk(s);
    d.settings.units[0].aliases = ['Filter'];
    d.items[0].available = 0;
    d.jobs = [{ id: 'visit', equipmentId: 'lift', title: 'Repair', serviceDate: s.paper.serviceDate }];
    d.priorIssues = [
      {
        id: 'tx',
        workOrderId: 'visit',
        itemId: 'filter',
        source: 'Shop',
        sourceVerified: true,
        reference: 'previous',
        quantity: 1,
        before: 1,
        after: 0,
        eligible: true,
      },
    ];
    renderDesk(d);
    await click('Match earlier issue');
    expect(screen.getByLabelText('Previous stock issue')).toHaveValue('tx');
    expect(screen.getByRole('button', { name: 'Confirm line 1' })).toBeEnabled();
    expect(issueStock).not.toHaveBeenCalled();
  });
});

describe('Reconfirming a linked QuickBooks payer', () => {
  it('recovers a stale payer binding without clearing the team, machine, visit or existing evidence', async () => {
    const s = fixture();
    s.paper.workOrderId = 'job';
    s.paper.matchEvidence = 'Dispatch verified serial';
    const data = desk(s);
    data.jobs = [
      {
        id: 'job',
        equipmentId: 'lift',
        title: 'Completed order',
        serviceDate: s.paper.serviceDate,
        reserved: true,
        reference: s.paper.reference,
      },
    ];
    const warning = 'The connected payer or company changed. Check the new match and confirm it again.';
    vi.mocked(reviewInvoice).mockRejectedValueOnce(new Error(warning));
    renderDesk(data);
    await click('Review invoice');
    expect(await screen.findByRole('button', { name: 'Check payer in step 2' })).toBeInTheDocument();
    await click('Reconfirm payer');
    expect(await screen.findByText(/Payer saved/)).toBeInTheDocument();
    expect(saveSlip).toHaveBeenCalledWith('org', s.id, s.revision, {
      ...s.paper,
      matchEvidence: expect.stringMatching(
        /^Dispatch verified serial\nQuickBooks payer reconfirmed · Customer account/,
      ),
    });
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    expect(reviewInvoice).toHaveBeenCalledTimes(1);
    await click('Review invoice');
    expect(reviewInvoice).toHaveBeenLastCalledWith('org', expect.objectContaining({ id: s.id, revision: 2 }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(exportInvoice).not.toHaveBeenCalled();
    expect(issueStock).not.toHaveBeenCalled();
  });
  it('allows reconfirmation on an older held paper after stock was recorded and leaves holds in place', async () => {
    const s = fixture();
    s.state = 'held';
    s.workOrderId = 'job';
    s.moves = [movement];
    s.paper.holds = ['Customer or payer', 'Missing PO'];
    vi.mocked(saveSlip).mockImplementation(async (_org, _id, revision, paper) => ({
      ...s,
      revision: revision + 1,
      paper,
    }));
    open(s);
    await click('Reconfirm payer');
    expect(await screen.findByText(/Payer saved/)).toBeInTheDocument();
    expect(saveSlip).toHaveBeenCalledWith('org', s.id, 1, {
      ...s.paper,
      matchEvidence: expect.stringContaining('Customer account'),
    });
    expect(screen.getByRole('button', { name: 'Review billing only' })).toBeDisabled();
    expect(issueStock).not.toHaveBeenCalled();
    expect(reviewInvoice).not.toHaveBeenCalled();
    expect(matchPapers).not.toHaveBeenCalled();
  });
  it('never accepts payer evidence as verification of a different machine', async () => {
    const s = fixture();
    s.paper.serial = 'different';
    open(s);
    await click('Reconfirm payer');
    await screen.findByText(/Payer saved/);
    expect(screen.getByLabelText('Machine match evidence')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    expect(screen.getByText(/Record how you verified the machine/)).toBeInTheDocument();
  });
  it('refuses to confirm a different destination than the one the clerk saw', async () => {
    const s = fixture();
    open(s);
    await screen.findByRole('button', { name: 'Reconfirm payer' });
    const updated = desk(s);
    updated.teams[0].payer = 'Another customer';
    vi.mocked(getDesk).mockResolvedValue(updated);
    await click('Reconfirm payer');
    expect(await screen.findByRole('alert')).toHaveTextContent('The customer link changed');
    expect(saveSlip).not.toHaveBeenCalled();
  });
  it.each(['missing payer', 'different customer', 'internal', 'no invoice access', 'recorded'] as const)(
    'respects restrictions for %s',
    async (restriction) => {
      const s = fixture();
      const d = desk(s);
      if (restriction === 'missing payer') d.teams[0].payer = undefined;
      if (restriction === 'different customer') s.paper.customer = 'Unverified';
      if (restriction === 'internal') s.paper.disposition = 'internal';
      if (restriction === 'no invoice access' && d.grant) d.grant.invoice = false;
      if (restriction === 'recorded') s.state = 'ready';
      renderDesk(d);
      await screen.findByLabelText('Customer team');
      expect(screen.queryByRole('button', { name: 'Reconfirm payer' })).not.toBeInTheDocument();
    },
  );
});

describe('Sales tax evidence', () => {
  const invoice = {
    id: 'q7',
    number: '478',
    totalCents: 9515,
    taxCents: 0,
    environment: 'sandbox',
    realmId: 'test',
  };
  const verified = {
    currentTotalCents: 10200,
    currentTaxCents: 685,
    amountsCheckedAt: '2026-12-26T12:00:00Z',
    amountsChanged: true,
  };
  it.each([
    'Taxable · QuickBooks calculates tax',
    'Taxable · QuickBooks manual tax · County district',
    'Taxable · QuickBooks automatic tax · Austin, TX',
  ])('shows the verified tax details once for %s', async (taxStatus) => {
    vi.mocked(reviewInvoice).mockResolvedValueOnce({ ...review, taxStatus, taxCents: null, totalCents: null });
    open(fixture());
    await click('Review invoice');
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Tax status · ' + taxStatus)).toBeVisible();
    expect(dialog.getByText(/Check the final tax/)).toBeVisible();
    expect(dialog.queryByText(/Tax · \$0.00/)).not.toBeInTheDocument();
  });
  it('saves the tax issue with a deliberate hold and no duplicate stock movement', async () => {
    const failure = 'The bookkeeper needs to set the sales tax group on the QuickBooks customer.';
    vi.mocked(reviewInvoice).mockRejectedValueOnce(new Error(failure));
    const s = { ...fixture(), moves: [movement], workOrderId: 'job' };
    open(s);
    await click('Review billing only');
    expect(await screen.findByRole('button', { name: 'Hold for Ali' })).toBeEnabled();
    expect(saveSlip).not.toHaveBeenCalled();
    await click('Hold for Ali');
    expect(screen.getByLabelText('Details for Accounting setup')).toHaveValue(failure);
    await click(/My stack/);
    expect(saveSlip).toHaveBeenCalledWith('org', s.id, 1, {
      ...s.paper,
      holds: ['Accounting setup'],
      holdDetails: { 'Accounting setup': failure },
    });
    expect(issueStock).not.toHaveBeenCalled();
    expect(exportInvoice).not.toHaveBeenCalled();
  });
  it('respects an existing tax-inclusive cap and keeps that amount on hold', async () => {
    const s = fixture();
    s.paper.ceilingCents = 120000;
    s.failure = 'The bookkeeper must verify the total including tax against the limit.';
    open(s);
    await click('Hold for Ali');
    expect(screen.getByLabelText('Details for Price or approval')).toHaveValue(s.failure);
    expect(screen.getByRole('button', { name: 'Review invoice' })).toBeDisabled();
    expect(s.paper.ceilingCents).toBe(120000);
  });
  it('flags zero tax on confirmed taxable lines on both the receipt and stack', async () => {
    open({ ...fixture(), state: 'posted', invoice: { ...invoice, hasTaxableLines: true } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/taxable lines and shows \$0.00/);
    expect(screen.getByRole('alert')).toHaveTextContent('Do not create another invoice');
    await click(/My stack/);
    expect(screen.getByRole('button', { name: /WO-106/ })).toHaveTextContent(/Check tax/);
    expect(screen.getByText(/Includes previous shifts/)).toBeVisible();
  });
  it.each([false, undefined])(
    'never infers taxable lines from the customer, balance, or zero tax alone (%s)',
    async (hasTaxableLines) => {
      const s = fixture();
      s.paper.taxTreatment = 'taxable';
      open({ ...s, state: 'posted', invoice: { ...invoice, hasTaxableLines, balanceCents: 0 } });
      expect(await screen.findByText(/At creation/)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );
  it('keeps the original zero tax receipt and reports a later verified correction separately', async () => {
    open({ ...fixture(), state: 'posted', invoice: { ...invoice, hasTaxableLines: true, ...verified } });
    expect(await screen.findByText(/At creation/)).toHaveTextContent('$95.15 including $0.00 tax');
    expect(screen.getByText(/Last verified/)).toHaveTextContent('$102.00 including $6.85 tax');
    expect(screen.getByRole('alert')).toHaveTextContent(/amounts changed/);
    expect(screen.queryByText(/Check sales tax/)).toBeNull();
    await click(/My stack/);
    expect(screen.getByRole('button', { name: /WO-106/ })).toHaveTextContent('$102.00 last verified');
    expect(screen.getByText('$95.15')).toBeVisible();
  });
  it.each([
    ['partially_paid', 6400, 'Partially paid'],
    ['overdue', 6400, 'Overdue'],
    ['voided', 0, 'Voided'],
    ['paid', 6400, 'Check in QuickBooks'],
    [undefined, 6400, 'Check in QuickBooks'],
  ] as const)('honors the current %s invoice over an earlier payment date', async (status, balanceCents, label) => {
    const paidAt = '2026-12-20T10:00:00Z';
    open(posted('REVISED-1', { ...verified, status, balanceCents, paidAt }));
    const balance = balanceCents ? '$64.00' : '$0.00';
    expect(await screen.findByText(label + ' · Balance ' + balance)).toBeVisible();
    expect(screen.queryByText('Paid ' + paidAt)).toBeNull();
    await click(/My stack/);
    const card = screen.getByRole('button', { name: /REVISED-1/ });
    expect(card).toHaveTextContent(label + ' · Balance ' + balance);
  });

  it('uses the current open status for pending amount verification after a historical payment', async () => {
    open(posted('REOPENED', { status: 'partially_paid', balanceCents: 6400, paidAt: '2026-12-20T10:00:00Z' }));
    expect(await screen.findByText('Partially paid · Balance $64.00')).toBeVisible();
    expect(screen.getByText('Pending QuickBooks verification')).toBeVisible();
  });

  function posted(reference: string, record: Partial<NonNullable<Slip['invoice']>>): Slip {
    const s = fixture();
    return {
      ...s,
      id: reference,
      state: 'posted',
      paper: { ...s.paper, reference },
      invoice: { ...invoice, id: reference, number: reference, ...record },
    };
  }
  it('reconciles all checked invoices including a confirmed void and filters changed records', async () => {
    open(
      posted('CHANGED-1', verified),
      posted('SAME-2', { ...verified, currentTotalCents: 9515, currentTaxCents: 0, amountsChanged: false }),
      posted('VOID-3', {
        ...verified,
        status: 'voided',
        currentTotalCents: 0,
        currentTaxCents: 0,
        hasTaxableLines: true,
      }),
    );
    await click(/My stack/);
    expect(screen.getByText('$285.45')).toBeVisible();
    expect(screen.getByText(/Last verified total/)).toHaveTextContent(
      'Last verified total · $197.15 including $6.85 tax · 2 changed',
    );
    await click('Changed invoices · 2');
    expect(screen.getByRole('button', { name: /VOID-3/ })).toHaveTextContent('Voided');
    expect(screen.getByRole('button', { name: /VOID-3/ })).not.toHaveTextContent('Check tax');
    expect(screen.getByRole('button', { name: /CHANGED-1/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /SAME-2/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Last verified total/)).toHaveTextContent('$102.00');
    expect(screen.getByText('$190.30')).toBeVisible();
  });
  it('scopes status counts, receipts, verification and stock to the search and active group', async () => {
    const older = posted('OTHER-1', verified);
    older.moves = [movement];
    older.workOrderId = 'old';
    const fresh = posted('BATCH-1', { totalCents: 12000, taxCents: 500 });
    fresh.moves = [movement];
    fresh.workOrderId = 'new';
    const pending = fixture();
    pending.paper.reference = 'BATCH-2';
    open(older, fresh, pending);
    await click(/My stack/);
    const totals = screen.getByRole('region', { name: 'Paperwork totals' });
    expect(totals).toHaveTextContent('$215.15');
    change('Search paperwork', ' batch- ');
    expect(totals).toHaveTextContent('Filtered totals · 2 of 3 papers');
    expect(totals).toHaveTextContent('Invoices created1');
    expect(totals).toHaveTextContent('$120.00');
    expect(totals).toHaveTextContent('Includes $5.00 tax');
    expect(totals).toHaveTextContent('Stock movements1');
    expect(totals).toHaveTextContent('0 of 1 verified · 1 pending');
    expect(totals).not.toHaveTextContent('1 changed');
    expect(screen.getByText(/Service recorded ·/)).toHaveTextContent('Service recorded · 1');
    expect(screen.getByRole('button', { name: 'Changed invoices · 0' })).toBeVisible();
    await click('Draft slips · 1');
    expect(totals).toHaveTextContent('1 of 3 papers');
    expect(totals).toHaveTextContent('Stock movements0');
    expect(totals).toHaveTextContent('$0.00');
    expect(totals).not.toHaveTextContent('checked');
    change('Search paperwork', 'no results');
    expect(totals).toHaveTextContent('0 of 3 papers');
    expect(screen.getByText('No papers match these filters.')).toBeVisible();
    await click('Clear filters');
    expect(screen.getByLabelText('Search paperwork')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'All · 3' })).toHaveAttribute('aria-pressed', 'true');
    expect(totals).toHaveTextContent('$215.15');
    expect(totals).toHaveTextContent('1 changed');
  });
  it('keeps partial checked amounts separate from original, stale and failed receipts', async () => {
    open(
      posted('CURRENT-1', verified),
      posted('NOT-CHECKED-2', {}),
      posted('FAILED-3', { ...verified, syncIssue: true }),
      posted('STALE-4', { ...verified, lastCheck: '2026-12-26T13:00:00Z' }),
      posted('VOID-5', { ...verified, status: 'voided' }),
    );
    await click(/My stack/);
    expect(screen.getByText('$475.75')).toBeVisible();
    expect(screen.getByText(/QuickBooks amounts ·/)).toHaveTextContent('1 of 5 verified · 1 pending · 3 invoice amounts unverified');
    expect(screen.getByText(/Verified subtotal/)).toHaveTextContent(
      'Verified subtotal · $102.00 including $6.85 tax · 1 changed',
    );
    expect(screen.queryByText(/Last verified total/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Changed invoices · 1' })).toBeVisible();
  });
  it('distinguishes a posted invoice awaiting its first check from a missing confirmation', async () => {
    const data = desk(posted('NEW-1', { status: 'draft', lastCheck: '2026-12-26T09:30:00Z' }));
    data.sync = { lastCheck: '2026-12-26T10:00:00Z' };
    renderDesk(data);
    expect(await screen.findByText('Pending QuickBooks verification')).toBeVisible();
    expect(screen.getByText(/hourly batches/)).toHaveTextContent('without submitting again');
    expect(screen.queryByText(/QuickBooks checked|Last verified|Check original request/)).toBeNull();
    await click(/My stack/);
    expect(screen.getByText(/QuickBooks amounts ·/)).toHaveTextContent('0 of 1 verified · 1 pending');
    expect(screen.getByText(/Last QuickBooks batch for this shop/)).toBeVisible();
    expect(screen.getByRole('button', { name: /NEW-1/ })).toHaveTextContent('Pending QuickBooks verification');
    expect(screen.getByRole('button', { name: 'Checking · 0' })).toBeVisible();
  });

  it('shows the exact server-reviewed customer text and keeps private approval separate', async () => {
    open(fixture());
    await screen.findByLabelText('Paper number');
    change('Service summary for the customer', 'Replaced filter');
    change('Approval or review evidence', 'Internal approval by dispatch');
    await click('Review invoice');
    const preview = within(await screen.findByRole('region', { name: 'Customer invoice text' }));
    expect(vi.mocked(reviewInvoice).mock.calls[0][1].paper.customerSummary).toBe('Replaced filter');
    expect(preview.getByText(review.customerMemo)).toBeVisible();
    expect(preview.getByText('Part - Filter (each)')).toBeInTheDocument();
    expect(preview.queryByText(/Internal approval/)).toBeNull();
    expect(preview.getByText(/Payor view/)).toBeVisible();
    expect(exportInvoice).not.toHaveBeenCalled();
  });

  it.each(['Invoice check in progress.', 'Scheduled check queued. Waiting for confirmation.'])(
    'finishes the shop notice after verification without a manual refresh (%s)',
    async (issue) => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      try {
        const data = desk(posted('NEW-1', verified));
        renderDesk({ ...data, sync: { issue } });
        await click(/My stack/);
        change('Search paperwork', 'NEW-');
        expect(screen.getByText(/QuickBooks amounts ·/)).toHaveTextContent('1 of 1 verified');
        expect(screen.getByText(/This stack updates automatically/)).toBeVisible();
        vi.mocked(getDesk).mockResolvedValue({ ...data, sync: { lastCheck: '2026-12-27T11:00:30Z' } });
        await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
        expect(await screen.findByText(/Last QuickBooks batch for this shop/)).toHaveTextContent('11:00:30');
        expect(screen.queryByText(/This stack updates automatically/)).toBeNull();
        expect(screen.getByLabelText('Search paperwork')).toHaveValue('NEW-');
        await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
        expect(getDesk).toHaveBeenCalledTimes(2);
        expect(exportInvoice).not.toHaveBeenCalled();
        expect(checkInvoice).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each(['stack', 'receipt'])('refreshes a pending %s and stops when verified, without submitting', async (view) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const other = posted('OLDER-2', {});
      open(posted('NEW-1', { status: 'draft' }), other);
      await screen.findByText('Pending QuickBooks verification');
      if (view === 'stack') {
        await click(/My stack/);
        change('Search paperwork', 'NEW-');
        expect(screen.getByText(/QuickBooks amounts ·/)).toHaveTextContent('0 of 1 verified · 1 pending');
      }
      vi.mocked(getDesk).mockResolvedValue(desk(posted('NEW-1', {
        ...verified, currentTotalCents: 9515, currentTaxCents: 0, amountsChanged: false,
      }), other));
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(await screen.findByText(/Last verified/)).toHaveTextContent('$95.15 including $0.00 tax');
      expect(screen.queryByText('Pending QuickBooks verification')).toBeNull();
      if (view === 'stack') {
        expect(screen.getByText(/QuickBooks amounts ·/)).toHaveTextContent('1 of 1 verified');
        expect(screen.getByLabelText('Search paperwork')).toHaveValue('NEW-');
      }
      await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
      expect(getDesk).toHaveBeenCalledTimes(2);
      expect(exportInvoice).not.toHaveBeenCalled();
      expect(checkInvoice).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('never refreshes an unfinished draft for a batch, and stops polling on a failed batch', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const data = desk(fixture());
      renderDesk({ ...data, sync: { issue: 'Invoice check in progress.' } });
      await screen.findByLabelText('Paper number');
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(getDesk).toHaveBeenCalledTimes(1);
      await click(/My stack/);
      const issue = 'The scheduler did not finish. Check the invoice sync settings.';
      vi.mocked(getDesk).mockResolvedValue({ ...data, sync: { issue } });
      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
      expect(await screen.findByText(/The invoice check didn’t finish/)).toHaveTextContent(
        /Ask the shop owner or an admin with QuickBooks access to check the connection/,
      );
      expect(screen.queryByText(/Check the invoice sync settings/)).toBeNull();
      expect(screen.queryByRole('link', { name: 'Check integrations' })).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(getDesk).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the editor and unrelated filters alone while another invoice waits', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      open(fixture(), posted('OTHER-1', {}));
      await screen.findByLabelText('Paper number');
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      await click(/My stack/);
      await click('Draft slips · 1');
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(getDesk).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not display a current amount after a failed check', async () => {
    open({
      ...fixture(),
      state: 'posted',
      invoice: { ...invoice, hasTaxableLines: true, ...verified, syncIssue: true },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('could not verify the current amounts');
    expect(screen.queryByText(/Last verified/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\$102.00/)).not.toBeInTheDocument();
  });
});
