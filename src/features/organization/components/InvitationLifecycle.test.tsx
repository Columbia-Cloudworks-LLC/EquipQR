import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { screen, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SimplifiedInvitationDialog } from './SimplifiedInvitationDialog';
import { InvitationInbox } from './InvitationInbox';
import { InvitationDelivery } from './InvitationDelivery';

const { send, inbox } = vi.hoisted(() => ({ send: vi.fn(), inbox: vi.fn() }));
vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({ formatDate: String, formatDateTime: String }),
}));
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'org', name: 'Workshop', userStatus: 'active', userRole: 'owner', memberCount: 1 } }),
}));
vi.mock('@/features/organization/hooks/useOrganizationInvitations', () => ({
  useCreateInvitation: () => ({ mutateAsync: send, isPending: false }),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: inbox } }));

function Invite() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open form</button>
      <SimplifiedInvitationDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

describe('Invitation lifecycle', () => {
  it.each(['Cancel', 'Send Invitation'])('clears Admin and the address on %s even if email fails', async action => {
    const user = userEvent.setup();
    render(<Invite />);
    expect(screen.getByText(/until they accept/)).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(/add them to the equipment team/);
    send.mockRejectedValueOnce(new Error('Email failed'));
    await user.type(screen.getByLabelText('Email Address'), 'test@example.org');
    screen.getByRole('combobox').focus();
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('option', { name: 'Admin' }));
    expect(screen.getByRole('status')).toHaveTextContent('Admins can manage');
    await user.click(screen.getByRole('button', { name: action }));
    await user.click(await screen.findByRole('button', { name: 'Open form' }));
    expect(screen.getByLabelText('Email Address')).toHaveValue('');
    expect(screen.getByRole('combobox')).toHaveTextContent('Member');
  });

  it('shows only an organization reference on the inbox review link', async () => {
    inbox.mockResolvedValueOnce({ data: [{
      id: 'invite', organization_id: 'org', organization_name: 'Workshop', role: 'admin',
      expires_at: '2030-05-23T00:00:00Z',
    }] });
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <InvitationInbox userId="recipient" />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('link', { name: 'Review invitation to Workshop' }))
      .toHaveAttribute('href', '/invitation/pending?organization=org');
    expect(inbox).toHaveBeenCalledWith('get_invitations_atomic', { user_uuid: 'recipient', org_id: null });
    expect(screen.getByText(/Admin · Expires/)).toBeInTheDocument();
  });

  it('offers a retry on the existing invitation and distinguishes provider acceptance from delivery', async () => {
    const member = {
      type: 'invitation', status: 'pending_invite', name: '', id: 'existing', organizationRole: 'member',
      email: 'test@example.org', attemptedAt: '2026-01-01T12:00:00Z', deliveryStatus: 'failed',
    } as const;
    const retry = vi.fn();
    const row = (deliveryStatus: string, email = String(member.email)) =>
      <InvitationDelivery member={{ ...member, deliveryStatus, email }} busy={false} onRetry={retry} />;
    const { rerender } = render(row('failed'));
    await userEvent.setup().click(screen.getByRole('button', { name: /Retry email/ }));
    expect(retry).toHaveBeenCalledWith('existing');
    rerender(row('accepted'));
    expect(screen.getByText('Email accepted by provider')).toBeInTheDocument();
    expect(screen.queryByText(/delivered/i)).toBeNull();
    rerender(row('failed', 'tester@example.test'));
    expect(screen.getByText('In-app invitation')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
