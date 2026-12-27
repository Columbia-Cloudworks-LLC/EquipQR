import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { googleWorkspace } from '@/lib/queryKeys';
import { getGoogleWorkspaceConnectionStatus } from '@/services/google-workspace';
import { useGoogleWorkspaceConnectionStatus } from './useGoogleWorkspaceConnectionStatus';

const current = { id: 'org-1', userRole: 'owner', userStatus: 'active' };
const other = { id: 'org-2', userRole: 'member', userStatus: 'active' };
const context = { currentOrganization: current, organizations: [current, other] };

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => context,
}));

vi.mock('@/services/google-workspace', () => ({
  getGoogleWorkspaceConnectionStatus: vi.fn(),
}));

const connected = {
  is_connected: true,
  connected_at: null,
  access_token_expires_at: null,
  scopes: null,
  domain: 'example.com',
  connected_email: null,
};

describe('useGoogleWorkspaceConnectionStatus', () => {
  let client: QueryClient;

  function wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }

  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.mocked(getGoogleWorkspaceConnectionStatus).mockReset().mockResolvedValue(connected);
    context.currentOrganization = current;
    context.organizations = [current, other];
  });

  it.each(['owner', 'admin'])('checks the connection for an active %s', async (userRole) => {
    context.currentOrganization = { ...current, userRole };
    context.organizations = [context.currentOrganization];
    const { result } = renderHook(() => useGoogleWorkspaceConnectionStatus(), { wrapper });
    await waitFor(() => expect(result.current.isConnected).toBe(true));
    expect(getGoogleWorkspaceConnectionStatus).toHaveBeenCalledWith(current.id);
  });

  it.each([
    { userRole: 'member' },
    { userStatus: 'inactive' },
    { userStatus: 'pending' },
    { isSupportAccess: true },
  ])('skips the admin RPC and hides cached details for %o', (membership) => {
    context.currentOrganization = { ...current, ...membership };
    context.organizations = [context.currentOrganization];
    client.setQueryData(googleWorkspace.connection(current.id), connected);
    const { result } = renderHook(() => useGoogleWorkspaceConnectionStatus(), { wrapper });
    expect(result.current.connectionStatus).toBeNull();
    expect(result.current.isConnected).toBe(false);
    expect(getGoogleWorkspaceConnectionStatus).not.toHaveBeenCalled();
  });

  it('uses the role in the target organization even when the current role differs', async () => {
    context.currentOrganization = other;
    const { result } = renderHook(
      () => useGoogleWorkspaceConnectionStatus({ organizationId: current.id }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isConnected).toBe(true));
    expect(getGoogleWorkspaceConnectionStatus).toHaveBeenCalledWith(current.id);
  });

  it('checks the requested membership and honors an explicitly disabled query', async () => {
    const { rerender, result } = renderHook(
      (options) => useGoogleWorkspaceConnectionStatus(options),
      { wrapper, initialProps: { organizationId: other.id, enabled: true } },
    );
    expect(getGoogleWorkspaceConnectionStatus).not.toHaveBeenCalled();
    rerender({ organizationId: '', enabled: true });
    rerender({ organizationId: 'unknown', enabled: true });
    rerender({ organizationId: current.id, enabled: false });
    expect(getGoogleWorkspaceConnectionStatus).not.toHaveBeenCalled();
    rerender({ organizationId: current.id, enabled: true });
    await waitFor(() => expect(result.current.isConnected).toBe(true));
    expect(getGoogleWorkspaceConnectionStatus).toHaveBeenCalledTimes(1);
  });
});
