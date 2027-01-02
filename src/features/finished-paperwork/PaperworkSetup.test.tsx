import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Setup } from './Setup';
import { PaperImport } from './PaperImport';
import { configure, saveSlip } from './api';
import type { Desk } from './contract';

vi.mock('./api', () => ({ configure: vi.fn(), saveSlip: vi.fn() }));

const desk: Desk = {
  admin: true,
  settings: { enabled: false, reviewer: 'Billing desk', units: [], grants: [] },
  teams: [{ id: 'shop', name: 'Team A', payer: 'Company A' }],
  members: [{ id: 'clerk', name: 'Mia' }],
  items: [{ id: 'oil', name: 'Shop oil', sku: 'OIL', available: 9, location: 'Depot' }],
  equipment: [],
  slips: [],
};
const input = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const button = (name: string) => screen.getByRole('button', { name });
const tick = (name: string | RegExp) => fireEvent.click(screen.getByRole('checkbox', { name }));
function setup(admin = true) {
  const onSaved = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Setup org="org" desk={{ ...desk, admin }} onSaved={onSaved} />
    </QueryClientProvider>,
  );
  return onSaved;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(configure).mockImplementation(async (_, settings) => settings);
  vi.mocked(saveSlip).mockImplementation(async (_, id, rev, paper) => ({
    paper,
    id,
    revision: rev + 1,
    state: paper.holds.length ? 'held' : 'draft',
  }));
});
afterEach(cleanup);
describe('Owner setup', () => {
  it('keeps a solo draft while revealing delegation when someone joins', () => {
    const client = new QueryClient();
    const view = (solo: boolean) => (
      <QueryClientProvider client={client}>
        <Setup org="org" user="owner" desk={desk} solo={solo} onSaved={vi.fn()} />
      </QueryClientProvider>
    );
    const { rerender } = render(view(true));
    expect(screen.getByText(/finish paperwork yourself/)).toBeVisible();
    expect(screen.queryByText('Employee access')).toBeNull();
    expect(screen.queryByText(/No employee has/)).toBeNull();
    input('Your label for paperwork to review later', 'Look over Friday');
    tick(/Enable finished paperwork/);
    rerender(view(false));
    expect(screen.getByLabelText('Who reviews exceptions?')).toHaveValue('Look over Friday');
    expect(screen.getByRole('checkbox', { name: /Enable finished paperwork/ })).toBeChecked();
    expect(screen.getByLabelText('Add employee')).toBeVisible();
    expect(configure).not.toHaveBeenCalled();
  });

  it('does not offer shop settings to a clerk', () => {
    setup(false);
    expect(screen.queryByText('Employee access')).not.toBeInTheDocument();
  });
  it('requires a team and grants only the requested right with explicit units and prices', async () => {
    const onSaved = setup();
    tick(/Enable finished paperwork/);
    input('Labor ($/hour)', '96.50');
    input('Add employee', 'clerk');
    fireEvent.click(button('Save shop settings'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Select a team');
    expect(configure).not.toHaveBeenCalled();
    tick(/Team A/);
    tick('Record stock use');
    fireEvent.click(button('Add stock rule'));
    input('Stock item', 'oil');
    input('Unit on paper', 'gal');
    input('Counted in', 'qt');
    input('Counts per paper unit', '4');
    input('Sale price per paper unit ($)', '18.40');
    fireEvent.click(button('Save shop settings'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(configure).toHaveBeenCalledWith(
      'org',
      expect.objectContaining({
        enabled: true,
        laborCents: 9650,
        grants: [{ userId: 'clerk', teamIds: ['shop'], issueStock: true, invoice: false, createEquipment: false }],
        units: [{ itemId: 'oil', unit: 'gal', countUnit: 'qt', factor: 4, priceCents: 1840 }],
      }),
    );
  });
  it('keeps owner changes after a rejected save', async () => {
    vi.mocked(configure).mockRejectedValueOnce(new Error('Choose a valid stock rule.'));
    const saved = setup();
    input('Who reviews exceptions?', 'Parts lead');
    fireEvent.click(button('Save shop settings'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a valid stock rule');
    expect(screen.getByLabelText('Who reviews exceptions?')).toHaveValue('Parts lead');
    expect(saved).not.toHaveBeenCalled();
  });
});

describe('Review an import', () => {
  const selectCsv = (csv: string) => {
    fireEvent.change(screen.getByLabelText('Paperwork CSV'), {
      target: { files: [{ size: csv.length, text: async () => csv }] },
    });
  };
  it('resumes with the same id after interruption and never replays a saved or duplicate row', async () => {
    const saved = vi.fn();
    let interrupted = false;
    vi.mocked(saveSlip).mockImplementation(async (_, id, rev, paper) => {
      if (paper.reference === 'B' && !interrupted) {
        interrupted = true;
        throw new Error('Connection interrupted');
      }
      return { id, revision: rev + 1, paper, state: 'held' };
    });
    render(<PaperImport org="org" desk={desk} onSaved={saved} />);
    fireEvent.click(button('Import CSV'));
    selectCsv(
      'ticket_ref,customer_as_written,service_date\nA,Company A,2026-12-25\na,Company A,2026-12-25\nB,Alias,Nov 4',
    );
    expect(await screen.findByText(/0 of 2 new slips saved/)).toHaveTextContent('1 duplicate');
    expect(saveSlip).not.toHaveBeenCalled();
    fireEvent.click(button('Save drafts'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Stopped at B');
    fireEvent.click(button('Resume import'));
    expect(await screen.findByText(/2 of 2 new slips saved/)).toBeInTheDocument();
    const calls = vi.mocked(saveSlip).mock.calls;
    expect(calls.map(([, , , paper]) => paper.reference)).toEqual(['A', 'B', 'B']);
    expect(calls[1][1]).toBe(calls[2][1]);
    expect(calls[2][3].holds).toEqual(['Service date', 'Customer or payer']);
    expect(calls[0][3].holds).toEqual([]);
    expect(saved).toHaveBeenCalledTimes(2);
  });
  it('rejects unknown columns before saving', async () => {
    render(<PaperImport org="org" desk={desk} onSaved={vi.fn()} />);
    fireEvent.click(button('Import CSV'));
    selectCsv('ticket_ref,tech_author,unknown\nX,John,42');
    expect(await screen.findByRole('alert')).toHaveTextContent('Unrecognized columns');
    expect(button('Save drafts')).toBeDisabled();
    expect(saveSlip).not.toHaveBeenCalled();
  });
});
