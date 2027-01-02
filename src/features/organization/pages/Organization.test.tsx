import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { customRender, renderAsPersona } from '@vitest-harness/utils/renderUtils';

const {
  mockInvalidateQueries,
  mockNavigate,
  mockCanManageOrganization,
  mockSetSearchParams,
  mockSearchParams,
  mockToastSuccess,
} = vi.hoisted(() => ({
  mockInvalidateQueries: vi.fn(),
  mockNavigate: vi.fn(),
  mockCanManageOrganization: vi.fn(),
  mockSetSearchParams: vi.fn(),
  mockSearchParams: {
    value: '',
  },
  mockToastSuccess: vi.fn(),
}));

const mockOrganizationState = vi.hoisted(() => ({
  currentOrganization: {
    id: 'org-123',
    name: 'Test Org',
    userRole: 'owner',
    userStatus: 'active',
  },
  isLoading: false,
}));

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query');
  return {
    ...actual,
    useQueryClient: () => ({
      invalidateQueries: mockInvalidateQueries,
    }),
  };
});

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useSearchParams: () => [new URLSearchParams(mockSearchParams.value), mockSetSearchParams],
    useNavigate: () => mockNavigate,
  };
});

vi.mock('sonner', () => ({
  toast: {
    success: mockToastSuccess,
    error: vi.fn(),
  },
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => mockOrganizationState,
}));

vi.mock('@/features/organization/hooks/useOrganizationMembers', () => ({
  useOrganizationMembersQuery: () => ({
    data: [],
    isLoading: false,
  }),
}));

vi.mock('@/features/organization/hooks/useWorkspacePersonalOrgMerge', () => ({
  usePendingWorkspaceMergeRequests: () => ({
    data: [],
  }),
}));

vi.mock('@/hooks/usePagePermissions', () => ({
  usePagePermissions: () => ({
    canManageMembers: true,
  }),
}));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    canManageOrganization: mockCanManageOrganization,
  }),
}));

vi.mock('@/features/organization/components/OrganizationOverview', () => ({
  OrganizationOverview: () => <div>Shop defaults</div>,
}));

vi.mock('@/features/organization/components/OrganizationSettings', () => ({
  OrganizationSettings: () => (
    <form aria-label="Organization settings form">
      <label htmlFor="organization-name">Organization Name</label>
      <input id="organization-name" />
    </form>
  ),
}));

vi.mock('@/features/organization/components/RestrictedOrganizationAccess', () => ({
  default: () => <div role="alert">Restricted Access</div>,
}));

vi.mock('@/features/organization/components/WorkspaceMergeRequestsCard', () => ({
  WorkspaceMergeRequestsCard: () => <div>Workspace Merge Requests</div>,
}));

import Organization from './Organization';

describe('Organization page OAuth callbacks', () => {
  beforeEach(() => {
    mockInvalidateQueries.mockReset();
    mockNavigate.mockReset();
    mockCanManageOrganization.mockReset();
    mockSetSearchParams.mockReset();
    mockToastSuccess.mockReset();
    mockSearchParams.value = '';
    mockOrganizationState.currentOrganization = {
      id: 'org-123',
      name: 'Test Org',
      userRole: 'owner',
      userStatus: 'active',
    };
    mockOrganizationState.isLoading = false;
    mockCanManageOrganization.mockReturnValue(true);
    window.location.hash = '';
  });

  it('handles qb_connected callbacks via shared integration OAuth hook', () => {
    mockSearchParams.value = 'qb_connected=true&realm_id=123';
    customRender(<Organization />);

    expect(mockToastSuccess).toHaveBeenCalledWith('QuickBooks connected successfully!');
    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ['quickbooks', 'connection'],
    });

    const [updatedParams, options] = mockSetSearchParams.mock.calls[0];
    expect(updatedParams).toBeInstanceOf(URLSearchParams);
    expect(updatedParams.get('qb_connected')).toBeNull();
    expect(updatedParams.get('realm_id')).toBeNull();
    expect(options).toEqual({ replace: true });
  });

  it('renders the overview for a manager and links the editor independently', () => {
    customRender(<Organization />);
    expect(screen.getByText('Shop defaults')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it.each(['support', 'ownership'])('denies direct owner-only links to admins (%s)', section => {
    mockOrganizationState.currentOrganization.userRole = 'admin';
    renderAsPersona(<Organization />, 'admin', { initialEntries: ['/dashboard/organization#' + section] });
    expect(screen.getByRole('alert')).toHaveTextContent('Restricted Access');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('keeps the edit form available to admins', () => {
    mockOrganizationState.currentOrganization.userRole = 'admin';
    renderAsPersona(<Organization />, 'admin', { initialEntries: ['/dashboard/organization#edit'] });
    expect(screen.getByRole('heading', { name: 'Organization profile' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Organization Name' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders denied state with no form fields when the user cannot manage the organization', () => {
    mockOrganizationState.currentOrganization.userRole = 'member';
    mockCanManageOrganization.mockReturnValue(false);

    customRender(<Organization />);

    expect(screen.getByRole('alert')).toHaveTextContent('Restricted Access');
    expect(
      screen.queryByRole('navigation', { name: 'Organization sections' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Organization Name' })).not.toBeInTheDocument();
  });
});
