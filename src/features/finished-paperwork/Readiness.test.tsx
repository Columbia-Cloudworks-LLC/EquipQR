import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Desk } from './contract';
import { ShopReadiness } from './Readiness';
import { ShopRecords } from './ShopRecords';
import { ShopEvidence } from './ShopEvidence';
import { inspectTeam, sandboxStep, type Readiness } from './accountingSetup';
const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
const desk: Desk = {
  admin: true,
  settings: { enabled: true, units: [], reviewer: 'Finance', grants: [] },
  slips: [],
  teams: [
    { id: 't', name: 'North', payer: 'North Inc.' },
    { id: 't2', name: 'South' },
  ],
  equipment: [],
  items: [],
  members: [],
  sync: { issue: 'No hourly sync.' },
};
const report: Readiness = {
  ready: false,
  environment: 'sandbox',
  realmId: '9',
  company: 'Practice',
  payer: 'North Inc.',
  customerId: '4',
  taxStatus: 'Taxable',
  issues: [],
  items: (['labor', 'part', 'mileage', 'travel', 'fee', 'supply'] as const).map((kind) => ({
    kind,
    name: kind === 'supply' ? 'Shop Supplies' : kind,
    ready: kind !== 'supply',
    taxable: kind !== 'supply' ? false : null,
  })),
};
const reply = {
  type: 'item',
  environment: 'sandbox',
  company: 'Practice',
  realmId: '9',
  name: 'Shop Supplies',
  taxable: false,
  fingerprint: 'review1',
  incomeName: 'Shop income',
  incomeId: '32',
};
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const data = (result: object) => ({ data: { success: true, ...result } });
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
});
describe('Shop readiness', () => {
  it('only links and checks a current team, even when the list changes', () => {
    const { rerender } = render(<ShopReadiness desk={desk} draft={desk.settings} org="org" />);
    const payerLink = () => screen.queryByRole('link', { name: /Manage team payer/ });
    expect(payerLink()).toHaveAttribute('href', '/dashboard/teams/t');
    change('Team to verify', 't2');
    expect(payerLink()).toHaveAttribute('href', '/dashboard/teams/t2');

    const updated = { ...desk, teams: desk.teams.slice(0, 1) };
    rerender(<ShopReadiness desk={updated} draft={desk.settings} org="org" />);
    expect(payerLink()).toBeNull();
    expect(screen.getByLabelText('Team to verify')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Check QuickBooks' })).toBeDisabled();
    expect(invoke).not.toHaveBeenCalled();

    change('Team to verify', 't');
    expect(payerLink()).toHaveAttribute('href', '/dashboard/teams/t');
    expect(screen.getByRole('button', { name: 'Check QuickBooks' })).toBeEnabled();
  });

  it('does not use a malformed team ID as a navigation path', () => {
    const badTeam = { ...desk, teams: [{ id: 'north/other', name: 'North' }] };
    render(<ShopReadiness desk={badTeam} draft={desk.settings} org="org" />);
    expect(screen.queryByRole('link', { name: /Manage team payer/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Check QuickBooks' })).toBeDisabled();
  });

  it('only inspects on request, shows missed checks and requires a second deliberate creation step', async () => {
    invoke
      .mockResolvedValueOnce(data({ readiness: report }))
      .mockResolvedValueOnce(data({ setup: reply }))
      .mockResolvedValueOnce(data({ setup: { ...reply, id: '123' } }))
      .mockResolvedValueOnce(data({ readiness: report }));
    render(<ShopReadiness desk={desk} draft={desk.settings} org="org" />);
    expect(screen.getByText('No hourly sync.')).toBeVisible();
    expect(invoke).not.toHaveBeenCalled();
    click('Check QuickBooks');
    fireEvent.click(await screen.findByText('Set up a sandbox record'));
    change('Record to create', 'supply');
    change('Tax setting', 'no');
    click('Review sandbox record');
    expect(await screen.findByText(/Service · Shop income/)).toBeVisible();
    expect(invoke).toHaveBeenCalledTimes(2);
    click('Create in sandbox');
    expect(invoke.mock.calls[2][1].body).toEqual({
      action: 'paperwork_setup_confirm',
      organizationId: 'org',
      realmId: '9',
      fingerprint: 'review1',
      target: { type: 'item', kind: 'supply', taxable: false },
    });
    expect(await screen.findByText('QuickBooks needs attention')).toBeInTheDocument();
  });
  it('shows the confirmed tax group and reports a tax configuration problem only once', async () => {
    const taxIssue = 'The bookkeeper needs to verify the customer’s sales tax group.';
    const items = report.items.map((i) => ({ ...i, ready: true, taxable: i.kind === 'fee' }));
    invoke
      .mockResolvedValueOnce(
        data({ readiness: { ...report, items, taxIssue, salesTax: null, issues: [taxIssue] } }),
      )
      .mockResolvedValueOnce(
        data({
          readiness: {
            ...report,
            items,
            ready: true,
            taxIssue: null,
            salesTax: 'QuickBooks manual tax · County group',
          },
        }),
      );
    render(<ShopReadiness desk={desk} draft={desk.settings} org="org" />);
    click('Check QuickBooks');
    expect(await screen.findByRole('alert')).toHaveTextContent(taxIssue);
    expect(screen.getAllByText(taxIssue)).toHaveLength(1);
    expect(screen.queryByText(/sales items verified/)).not.toBeInTheDocument();
    click('Check QuickBooks');
    expect(await screen.findByText(/QuickBooks manual tax · County group/)).toBeVisible();
    expect(screen.getByText(/sales items verified/)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('requires every category and verified customer before reporting readiness', async () => {
    invoke.mockResolvedValueOnce(data({ readiness: { ...report, ready: true } }));
    await expect(inspectTeam('org', 't')).rejects.toThrow(/complete setup/);
  });
  it('never offers a production write and refuses a changed company', async () => {
    const target = { type: 'item', kind: 'supply', taxable: false } as const;
    await expect(sandboxStep('org', { ...report, environment: 'production' }, target)).rejects.toThrow(
      /sandbox company/,
    );
    expect(invoke).not.toHaveBeenCalled();
    invoke.mockResolvedValueOnce(data({ setup: { ...reply, realmId: '33' } }));
    await expect(sandboxStep('org', report, target)).rejects.toThrow(/did not match/);
  });
  it('retains a validated alias and blocks ambiguous names', () => {
    const update = vi.fn();
    render(<ShopRecords desk={desk} draft={desk.settings} update={update} />);
    fireEvent.click(screen.getByText(/Approved customer names/));
    change('Verified payer', 't');
    change('Name as written', 'South');
    change('Customer verification reference', 'Roster 3');
    expect(screen.getByRole('button', { name: 'Add approved name' })).toBeDisabled();
    change('Name as written', 'NOR');
    click('Add approved name');
    expect(update).toHaveBeenCalledWith({ aliases: [{ teamId: 't', name: 'NOR', evidence: 'Roster 3' }] });
  });
  it('keeps the evidence on its own reference', () => {
    render(
      <ShopEvidence
        desk={{
          ...desk,
          settings: {
            ...desk.settings,
            confirmations: [
              { reference: 'R', note: 'Signed work ticket' },
              { reference: 'R2', note: 'Other job' },
            ],
          },
        }}
        paper={{
          reference: 'R',
          notes: '',
          equipment: '',
          customer: '',
          serviceDate: '',
          author: '',
          serial: '',
          holds: [],
          lines: [],
          disposition: 'invoice',
        }}
      />,
    );
    expect(screen.getByText('Signed work ticket')).toBeVisible();
    expect(screen.queryByText('Other job')).toBeNull();
  });
});
