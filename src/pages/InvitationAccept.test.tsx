import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, fireEvent, waitFor } from '@vitest-harness/utils/test-utils';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import InvitationAccept from './InvitationAccept';
import * as useAuthModule from '@/hooks/useAuth';

// Mock router hooks
const mockNavigate = vi.fn();
let mockRouteToken = 'valid-token';
const mockPending = vi.fn();
const mockRefresh = vi.fn();

vi.mock('@/hooks/useSession', () => ({
  useSession: () => ({ isLoading: false, refreshSession: mockRefresh }),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useParams: () => ({ token: mockRouteToken })
  };
});

// Mock hooks
vi.mock('@/hooks/useAuth', () => ({
  useAuth: vi.fn(() => ({
    user: { id: 'user-1', email: 'test@test.com' }
  }))
}));

// Mock Supabase client
const mockRpc = vi.fn();
const mockMembership = vi.fn();
const mockUpdate = vi.fn(() => ({
  eq: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  single: vi.fn().mockResolvedValue({ data: {id:'inv-1'}, error: null }),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: () => ({
      select: (columns: string) => ({
        eq: vi.fn().mockReturnThis(),
        gt: vi.fn().mockReturnThis(),
        maybeSingle: columns === 'invitation_token' ? mockPending : mockMembership,
      }),
      update: mockUpdate
    })
  }
}));

// Mock toast
vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn()
  }
}));

// Mock logger
vi.mock('@/utils/logger', () => ({
  logger: {
    debug: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  },
}));

const mockInvitation = {
  id: 'inv-1',
  email: 'test@test.com',
  role: 'member',
  status: 'pending',
  organization_id: 'org-1',
  organization_name: 'Test Organization',
  invited_by_name: 'John Admin',
  message: 'Welcome to the team!',
  expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString() // 7 days from now
};

describe('InvitationAccept Page', () => {
  beforeEach(() => {
    mockRouteToken = 'valid-token';
    mockNavigate.mockClear();
    mockRefresh.mockClear();
    mockRpc.mockClear();
    mockUpdate.mockClear();
    vi.mocked(useAuthModule.useAuth).mockReturnValue({
      user: { id: 'user-1', email: 'test@test.com' },
    } as ReturnType<typeof useAuthModule.useAuth>);
    sessionStorage.clear();
    localStorage.clear();
  });

  it('retries a failed fresh-tab lookup and resumes without auto-accepting', async () => {
    mockRouteToken = 'pending';
    vi.mocked(useAuthModule.useAuth, { partial: true }).mockReturnValue({
      user: {
        id: 'user-1',
        email: 'test@test.com',
        app_metadata: {},
        aud: 'authenticated',
        created_at: '2026-01-01T00:00:00Z',
        user_metadata: { invited_organization_id: '00000000-0000-4000-8000-000000000001' },
      },
      isLoading: false,
    });
    mockPending.mockResolvedValueOnce({ data: null, error: { message: 'offline' } })
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce({ data: { invitation_token: 'verified-invite' }, error: null });
    mockRpc.mockResolvedValueOnce({ data: [mockInvitation], error: null });
    render(<InvitationAccept />);
    fireEvent.click(await screen.findByRole('button', { name: /try again/i }));
    fireEvent.click(await screen.findByRole('button', { name: /try again/i }));
    expect(await screen.findByRole('button', { name: /accept invitation/i })).toBeVisible();
    expect(mockRpc).toHaveBeenCalledWith('get_invitation_by_token_secure', { p_token: 'verified-invite' });
    expect(mockRpc).toHaveBeenCalledTimes(1);
  });

  it('offers manual recovery when the current account has no invitation hint', async () => {
    mockRouteToken = 'pending';
    render(<InvitationAccept />);
    expect(await screen.findByRole('heading', { name: /reopen your invitation/i })).toBeVisible();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  describe('Loading State', () => {
    it('shows loading state while fetching invitation', () => {
      mockRpc.mockImplementation(() => new Promise(() => {})); // Never resolves

      render(<InvitationAccept />);

      expect(screen.getByText('Loading invitation...')).toBeInTheDocument();
    });
  });

  describe('Error States', () => {
    it('covers expired, used and mismatched links when the secure lookup returns no rows', async () => {
      mockRpc.mockResolvedValue({ data: [], error: null });

      render(<InvitationAccept />);

      await waitFor(() => {
        expect(screen.getByText('Can’t open invitation')).toBeInTheDocument();
      });
      expect(screen.getByText(/Invitation not found/)).toBeInTheDocument();
      expect(screen.getByText(/invited email address/)).toBeInTheDocument();
      expect(screen.getByText(/expired or was already used/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /switch accounts/i })).toBeEnabled();
    });

    it('shows error when supabase returns an error', async () => {
      mockRpc.mockResolvedValue({ data: null, error: { message: 'Database error' } });

      render(<InvitationAccept />);

      await waitFor(() => {
        expect(screen.getByText('Can’t open invitation')).toBeInTheDocument();
      });
    });
  });

  describe('Valid Invitation Display', () => {
    beforeEach(() => {
      mockRpc.mockImplementation((fnName: string) => {
        if (fnName === 'get_invitation_by_token_secure') {
          return Promise.resolve({ data: [mockInvitation], error: null });
        }
        return Promise.resolve({ data: null, error: null });
      });
    });

    it('displays organization name', async () => {
      render(<InvitationAccept />);

      await waitFor(() => {
        expect(screen.getByText('Test Organization')).toBeInTheDocument();
      });
    });

    it('displays role badge', async () => {
      render(<InvitationAccept />);

      await waitFor(() => {
        expect(screen.getByText('member')).toBeInTheDocument();
      });
    });

    it('displays inviter name', async () => {
      render(<InvitationAccept />);

      await waitFor(() => {
        expect(screen.getByText('John Admin')).toBeInTheDocument();
      });
    });

    it('displays personal message when present', async () => {
      render(<InvitationAccept />);

      await waitFor(() => {
        expect(screen.getByText(/"Welcome to the team!"/)).toBeInTheDocument();
      });
    });

    it('displays accept and decline buttons', async () => {
      render(<InvitationAccept />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /accept invitation/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /decline/i })).toBeInTheDocument();
      });
    });

    it('displays what you get access to section', async () => {
      render(<InvitationAccept />);

      await waitFor(() => {
        expect(screen.getByText("What you'll get access to:")).toBeInTheDocument();
        expect(screen.getByText(/Equipment tracking and management/)).toBeInTheDocument();
      });
    });
  });

  it.each([
    { expires_at: new Date(0).toISOString() },
    { expires_at: 'invalid' },
    { status: 'accepted' },
  ])('blocks actions on stale invitation data %o', async (changes) => {
    mockRpc.mockResolvedValue({ data: [{ ...mockInvitation, ...changes }], error: null });
    render(<InvitationAccept />);
    expect(await screen.findByText(/expired or was already used/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /accept|decline/i })).not.toBeInTheDocument();
  });

  describe('Accept Invitation Flow', () => {
    it('replaces the cached organization list only for the joining user before opening the dashboard', async () => {
      const client = new QueryClient();
      const roster = ['simple-organizations', 'user-1'];
      const pending = ['my-invitations', 'user-1'];
      const other = ['simple-organizations', 'user-2'];
      client.setQueryData(roster, [{ id: 'org-old' }]);
      client.setQueryData(pending, [mockInvitation]);
      client.setQueryData(other, [{ id: 'org-other' }]);
      let selectionAtRefresh: string | null = null;
      mockRefresh.mockImplementationOnce(async () => {
        selectionAtRefresh = localStorage.getItem('equipqr_current_organization');
      });
      mockRpc.mockImplementation((fnName: string) => {
        if (fnName === 'get_invitation_by_token_secure') {
          return Promise.resolve({ data: [mockInvitation], error: null });
        }
        if (fnName === 'accept_invitation_atomic') {
          return Promise.resolve({
            data: {
              success: true,
              organization_id: 'org-1',
              organization_name: 'Test Organization',
            },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      });

      render(<QueryClientProvider client={client}><InvitationAccept /></QueryClientProvider>);

      const acceptButton = await screen.findByRole('button', { name: /accept invitation/i });
      fireEvent.click(acceptButton);

      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/dashboard', { replace: true }));
      expect(mockRpc).toHaveBeenCalledWith('accept_invitation_atomic', { p_invitation_token: 'valid-token' });
      expect(mockRefresh).toHaveBeenCalledWith(true);
      expect(selectionAtRefresh).toBe('org-1');
      expect(client.getQueryData(roster)).toBeUndefined();
      expect(client.getQueryData(pending)).toBeUndefined();
      expect(client.getQueryData(other)).toEqual([{ id: 'org-other' }]);
      client.clear();
    });
  });

  it('does not claim a revoked Google Workspace seat is active', async () => {
    mockRpc.mockResolvedValueOnce({ data: [mockInvitation], error: null })
      .mockResolvedValueOnce({ data: { success: false, error: 'User is already a member of this organization' }, error: null });
    mockMembership.mockResolvedValue({ data: { status: 'inactive', access_source: 'google_workspace' } });
    render(<InvitationAccept />);
    fireEvent.click(await screen.findByRole('button', { name: /accept invitation/i }));
    expect(await screen.findByText(/membership is inactive/i)).toBeInTheDocument();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  describe('Decline Invitation Flow', () => {
    it('declines invitation and navigates to home', async () => {
      mockRpc.mockResolvedValue({ data: [mockInvitation], error: null });

      render(<InvitationAccept />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /decline/i })).toBeInTheDocument();
      });

      const declineButton = screen.getByRole('button', { name: /decline/i });
      fireEvent.click(declineButton);

      await waitFor(() => {
        expect(mockNavigate).toHaveBeenCalledWith('/');
      });
    });
  });

  describe('Unauthenticated User', () => {
    it('redirects to auth page with invitation params when not logged in', async () => {
      vi.mocked(useAuthModule.useAuth).mockReturnValue({
        user: null
      } as ReturnType<typeof useAuthModule.useAuth>);

      mockRpc.mockResolvedValue({ data: [mockInvitation], error: null });

      render(<InvitationAccept />);

      await waitFor(() => {
        expect(mockNavigate).toHaveBeenCalled();
      });

      const navigateCall = mockNavigate.mock.calls[0][0];
      expect(navigateCall).toContain('/auth');
      expect(navigateCall).toBe('/auth?tab=signup');
      expect(mockNavigate.mock.calls[0][1].state.invitation.email).toBe(mockInvitation.email);
    });

    it('stores pending redirect in session storage', async () => {
      vi.mocked(useAuthModule.useAuth).mockReturnValue({
        user: null
      } as ReturnType<typeof useAuthModule.useAuth>);

      mockRpc.mockResolvedValue({ data: [mockInvitation], error: null });
      // vitest/setup.ts replaces window.location with a plain object, so set its fields directly.
      const { pathname, search } = window.location;
      window.location.pathname = '/invitation/valid-token';
      window.location.search = '?ref=email';

      try {
        render(<InvitationAccept />);

        await waitFor(() => {
          expect(sessionStorage.getItem('pendingRedirect')).toBe('/invitation/valid-token?ref=email');
        });
      } finally {
        window.location.pathname = pathname;
        window.location.search = search;
      }
    });
  });
});
