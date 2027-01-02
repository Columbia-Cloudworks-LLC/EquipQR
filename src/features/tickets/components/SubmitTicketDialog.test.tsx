import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SubmitTicketDialog from './SubmitTicketDialog';

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'admin' | 'member',
  submit: vi.fn(),
  operatorsFailed: false,
  retry: vi.fn(),
  grant: vi.fn(),
}));

vi.mock('@/hooks/useSimpleOrganization', () => ({
  useSimpleOrganizationSafe: () => ({
    organizationId: 'org-1',
    currentOrganization: { id: 'org-1', userRole: state.role },
  }),
}));

vi.mock('../hooks/useSubmitTicket', () => ({
  useSubmitTicket: () => ({ mutate: state.submit, isPending: false }),
}));

vi.mock('../utils/sessionDiagnostics', () => ({
  collectSessionDiagnostics: () => ({}),
}));

vi.mock('@/features/organization/hooks/useSupportAccess', () => ({
  DEFAULT_SUPPORT_ACCESS_HOURS: 24,
  grantSupportAccess: state.grant,
  useSupportOperators: () => ({ data: ['ops@example.test'], isError: state.operatorsFailed, refetch: state.retry }),
}));

function renderDialog(image?: Promise<string | null>) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<SubmitTicketDialog open image={image} onOpenChange={() => {}} />, { wrapper });
}

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText('What were you trying to do?'), {
    target: { value: 'Saving a work order shows an error every time.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Submit Report' }));
}

describe('SubmitTicketDialog support access', () => {
  beforeEach(() => {
    state.role = 'owner';
    state.operatorsFailed = false;
    state.submit.mockReset();
    state.grant.mockReset();
    state.submit.mockImplementation((_payload, opts: { onSuccess: (r: { ticketId: string }) => void }) =>
      opts.onSuccess({ ticketId: 'ticket-9' }),
    );
    state.grant.mockResolvedValue({
      expiresAt: '2026-10-17T00:00:00Z',
      extended: false,
      operatorsNotified: true,
    });
  });

  it('does not grant access unless the owner opts in', () => {
    renderDialog();
    fillAndSubmit();
    expect(state.submit).toHaveBeenCalledTimes(1);
    expect(state.grant).not.toHaveBeenCalled();
  });

  it('offers a retry without granting stale operator access', async () => {
    state.operatorsFailed = true;
    renderDialog();
    fireEvent.click(screen.getByText('What else is included?'));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(state.retry).toHaveBeenCalled();
    fillAndSubmit();
    await waitFor(() => expect(state.submit).toHaveBeenCalled());
    expect(state.grant).not.toHaveBeenCalled();
  });

  it('grants 24 hours tied to the ticket when the owner opts in', async () => {
    renderDialog();
    fireEvent.click(screen.getByLabelText(/Let EquipQR Support access my organization for 24 hours/));
    fillAndSubmit();
    await waitFor(() =>
      expect(state.grant).toHaveBeenCalledWith({
        organizationId: 'org-1',
        durationHours: 24,
        source: 'bug_report',
        ticketRef: 'ticket-9',
        expectedOperators: ['ops@example.test'],
      }),
    );
  });

  it('tells non-owners to ask their owner', () => {
    state.role = 'admin';
    renderDialog();
    expect(screen.getByText('Ask your organization owner to grant support access.')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Let EquipQR Support/)).not.toBeInTheDocument();
  });

  it('sends no attachments or optional logs by default', async () => {
    renderDialog(Promise.resolve('/9j/test'));
    await waitFor(() => expect(screen.getByText('Add screenshot')).toBeEnabled());
    expect(state.submit).not.toHaveBeenCalled();
    fillAndSubmit();
    expect(state.submit.mock.calls[0][0]).toMatchObject({
      evidence: {},
      includeDiagnostics: false,
      includeScreenshot: false,
      includeReplay: false,
    });
  });

  it('previews and submits a screenshot only after consent', async () => {
    renderDialog(Promise.resolve('/9j/test'));
    await waitFor(() => expect(screen.getByText('Add screenshot')).toBeEnabled());
    fireEvent.click(screen.getByText('Add screenshot'));
    expect(screen.getByAltText('Masked screenshot to include')).toBeInTheDocument();
    expect(state.submit).not.toHaveBeenCalled();
    fillAndSubmit();
    expect(state.submit.mock.calls[0][0].evidence).toEqual({ screenshot: '/9j/test' });
  });

  it('allows removal, cancellation and a text-only fallback', async () => {
    renderDialog(Promise.resolve('/9j/test'));
    await waitFor(() => expect(screen.getByText('Add screenshot')).toBeEnabled());
    fireEvent.click(screen.getByText('Add screenshot'));
    fireEvent.click(screen.getByText('Remove image'));
    fireEvent.click(screen.getByText('Cancel'));
    expect(state.submit).not.toHaveBeenCalled();
  });
});
