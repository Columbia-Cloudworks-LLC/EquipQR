import React from 'react';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { customRender } from '@vitest-harness/utils/renderUtils';

// Hoisted mocks
const {
  mockSyncUsers,
  mockSelectMembers,
  mockGenerateAuthUrl,
} = vi.hoisted(() => ({
  mockSyncUsers: vi.fn(),
  mockSelectMembers: vi.fn(),
  mockGenerateAuthUrl: vi.fn(),
}));

const mockOnboardingState = vi.hoisted(() => vi.fn());
const mockConnectionStatus = vi.hoisted(() => vi.fn());
const mockDirectoryUsers = vi.hoisted(() => vi.fn());

// Mock services
vi.mock('@/services/google-workspace', () => ({
  syncGoogleWorkspaceUsers: (...args: unknown[]) => mockSyncUsers(...args),
  selectGoogleWorkspaceMembers: (...args: unknown[]) => mockSelectMembers(...args),
  getGoogleWorkspaceConnectionStatus: (...args: unknown[]) => mockConnectionStatus(...args),
  listWorkspaceDirectoryUsers: (...args: unknown[]) => mockDirectoryUsers(...args),
}));

vi.mock('@/services/google-workspace/auth', () => ({
  generateGoogleWorkspaceAuthUrl: (...args: unknown[]) => mockGenerateAuthUrl(...args),
  isGoogleWorkspaceConfigured: () => true,
}));

// Mock hooks
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: {
      id: 'user-123',
      email: 'test@example.com',
      app_metadata: { provider: 'google', providers: ['google'] },
    },
  }),
}));

const mockCanManageWorkspace = vi.hoisted(() => vi.fn(() => true));

vi.mock('@/hooks/useSession', () => ({
  useSession: () => ({
    refreshSession: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('@/features/organization/hooks/useGoogleWorkspaceManageAccess', () => ({
  useGoogleWorkspaceManageAccess: () => ({
    canManage: mockCanManageWorkspace(),
  }),
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({
    currentOrganization: { id: 'current-org-123', name: 'Test Org' },
    switchOrganization: vi.fn(),
  }),
}));

const mockRefetch = vi.fn().mockResolvedValue(undefined);

vi.mock('@/hooks/useWorkspaceOnboarding', () => ({
  useWorkspaceOnboardingState: () => ({
    data: mockOnboardingState(),
    isLoading: false,
    refetch: mockRefetch,
  }),
}));

// Mock useAppToast
const mockToast = vi.fn();
vi.mock('@/hooks/useAppToast', () => ({
  useAppToast: () => ({ toast: mockToast }),
}));

// Mock useSearchParams
let mockParams = new URLSearchParams();
const mockSetSearchParams = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useSearchParams: () => [mockParams, mockSetSearchParams],
  };
});

// Mock TanStack Query
vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query');
  return {
    ...actual,
    useQueryClient: () => ({
      invalidateQueries: vi.fn(),
    }),
    useQuery: ({ queryKey, enabled }: { queryKey: string[]; enabled: boolean }) => {
      if (!enabled) {
        return { data: undefined, isLoading: false };
      }
      if (queryKey.includes('connection')) {
        return { data: mockConnectionStatus(), isLoading: false };
      }
      if (queryKey.includes('directory-users')) {
        return { data: mockDirectoryUsers() || [], isLoading: false };
      }
      return { data: undefined, isLoading: false };
    },
  };
});

// Import after mocks
import WorkspaceOnboarding from './WorkspaceOnboarding';

describe('WorkspaceOnboarding', () => {
  beforeEach(() => {
    mockSyncUsers.mockReset();
    mockSelectMembers.mockReset();
    mockGenerateAuthUrl.mockReset();
    mockToast.mockReset();
    mockRefetch.mockReset();
    mockOnboardingState.mockReset();
    mockConnectionStatus.mockReset();
    mockDirectoryUsers.mockReset();
    mockParams = new URLSearchParams();
    mockSetSearchParams.mockReset().mockImplementation(params => { mockParams = params; });
    mockCanManageWorkspace.mockReset();
    mockCanManageWorkspace.mockReturnValue(true);
  });

  it('retains the callback error when cleaning up the address', () => {
    mockParams = new URLSearchParams('gw_error=access_denied');
    mockOnboardingState.mockReturnValue({ domain: 'example.com', workspace_org_id: null });
    customRender(<WorkspaceOnboarding />);
    expect(mockParams.has('gw_error')).toBe(false);
    expect(screen.getByText('Connection Failed')).toBeInTheDocument();
  });

  it('shows connect button for unclaimed domain', () => {
    mockOnboardingState.mockReturnValue({
      email: 'test@example.com',
      domain: 'example.com',
      domain_status: 'unclaimed',
      workspace_org_id: null,
      is_workspace_connected: false,
    });
    mockConnectionStatus.mockReturnValue({
      is_connected: false,
      domain: null,
    });

    customRender(<WorkspaceOnboarding />);

    expect(screen.getByRole('button', { name: /connect google workspace/i })).toBeInTheDocument();
  });

  it('shows connect button for claimed but not connected domain', () => {
    mockOnboardingState.mockReturnValue({
      email: 'test@example.com',
      domain: 'example.com',
      domain_status: 'claimed',
      workspace_org_id: 'org-123',
      is_workspace_connected: false,
    });
    mockConnectionStatus.mockReturnValue({
      is_connected: false,
      domain: null,
    });

    customRender(<WorkspaceOnboarding />);

    expect(screen.getByRole('button', { name: /connect google workspace/i })).toBeInTheDocument();
  });

  it('starts OAuth flow when connect button is clicked', async () => {
    mockOnboardingState.mockReturnValue({
      email: 'test@example.com',
      domain: 'example.com',
      domain_status: 'unclaimed',
      workspace_org_id: null,
      is_workspace_connected: false,
    });
    mockConnectionStatus.mockReturnValue({
      is_connected: false,
      domain: null,
    });
    mockGenerateAuthUrl.mockResolvedValue('https://accounts.google.com/o/oauth2/v2/auth?...');

    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...originalLocation, href: '' },
    });

    try {
      customRender(<WorkspaceOnboarding />);

      const button = screen.getByRole('button', { name: /connect google workspace/i });
      fireEvent.click(button);

      await waitFor(() => {
        expect(mockGenerateAuthUrl).toHaveBeenCalled();
      });
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        writable: true,
        value: originalLocation,
      });
    }
  });

  it('shows sync and member selection for connected workspace', () => {
    mockOnboardingState.mockReturnValue({
      email: 'test@example.com',
      domain: 'example.com',
      domain_status: 'claimed',
      workspace_org_id: 'org-123',
      is_workspace_connected: true,
    });
    mockConnectionStatus.mockReturnValue({
      is_connected: true,
      domain: 'example.com',
      connected_at: '2026-01-18T00:00:00Z',
    });
    mockDirectoryUsers.mockReturnValue([
      {
        id: 'user-1',
        organization_id: 'org-123',
        google_user_id: 'google-1',
        primary_email: 'alice@example.com',
        full_name: 'Alice Smith',
        suspended: false,
      },
    ]);

    customRender(<WorkspaceOnboarding />);

    expect(screen.getByText(/google workspace connected/i)).toBeInTheDocument();
    expect(screen.getByText(/connected domain: example.com/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sync directory/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /disconnect google workspace/i })).toBeInTheDocument();
    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getByText('Alice Smith')).toBeInTheDocument();
    mockSelectMembers.mockReturnValue(new Promise(() => {}));
    fireEvent.click(screen.getByRole('checkbox', { name: /select alice/i }));
    const add = screen.getByRole('button', { name: /add selected members/i });
    fireEvent.click(add);
    expect(add).toBeDisabled();
    fireEvent.click(add);
    expect(mockSelectMembers).toHaveBeenCalledTimes(1);
  });

  it('handles directory sync', async () => {
    mockOnboardingState.mockReturnValue({
      email: 'test@example.com',
      domain: 'example.com',
      domain_status: 'claimed',
      workspace_org_id: 'org-123',
      is_workspace_connected: true,
    });
    mockConnectionStatus.mockReturnValue({
      is_connected: true,
      domain: 'example.com',
    });
    mockDirectoryUsers.mockReturnValue([]);
    mockSyncUsers.mockResolvedValue({ usersSynced: 10 });

    customRender(<WorkspaceOnboarding />);

    const syncButton = screen.getByRole('button', { name: /sync directory/i });
    fireEvent.click(syncButton);

    await waitFor(() => {
      expect(mockSyncUsers).toHaveBeenCalledWith('org-123');
    });

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith({
        title: 'Directory synced',
        description: '10 users loaded.',
      });
    });
  });

  it('hides disconnect action for non-admin workspace members', () => {
    mockCanManageWorkspace.mockReturnValue(false);
    mockOnboardingState.mockReturnValue({
      email: 'test@example.com',
      domain: 'example.com',
      domain_status: 'claimed',
      workspace_org_id: 'org-123',
      is_workspace_connected: true,
    });
    mockConnectionStatus.mockReturnValue({
      is_connected: true,
      domain: 'example.com',
      connected_at: '2026-01-18T00:00:00Z',
    });
    mockDirectoryUsers.mockReturnValue([]);

    customRender(<WorkspaceOnboarding />);

    expect(screen.getByText(/google workspace connected/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /disconnect google workspace/i })).not.toBeInTheDocument();
    expect(
      screen.getByText(/only organization owners and admins can disconnect google workspace/i),
    ).toBeInTheDocument();
  });

  it('shows message for consumer domains', () => {
    mockOnboardingState.mockReturnValue({
      email: 'test@gmail.com',
      domain: 'gmail.com',
      domain_status: 'unclaimed',
      workspace_org_id: null,
      is_workspace_connected: false,
    });

    customRender(<WorkspaceOnboarding />);

    expect(screen.getByText(/google workspace onboarding is available for business google accounts/i)).toBeInTheDocument();
  });

  it('handles OAuth connection error', async () => {
    mockOnboardingState.mockReturnValue({
      email: 'test@example.com',
      domain: 'example.com',
      domain_status: 'unclaimed',
      workspace_org_id: null,
      is_workspace_connected: false,
    });
    mockConnectionStatus.mockReturnValue({
      is_connected: false,
      domain: null,
    });
    mockGenerateAuthUrl.mockRejectedValue(new Error('OAuth configuration error'));

    customRender(<WorkspaceOnboarding />);

    const button = screen.getByRole('button', { name: /connect google workspace/i });
    fireEvent.click(button);

    await waitFor(() => {
      expect(mockToast).toHaveBeenCalledWith({
        title: 'Failed to start Google Workspace connection',
        description: 'OAuth configuration error',
        variant: 'error',
      });
    });
  });
});
