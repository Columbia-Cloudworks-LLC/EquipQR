/**
 * QuickBooks Integration Component Tests
 * 
 * Tests for the QuickBooks OAuth connection UI component
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { clickButtonWhenReady } from '@vitest-harness/utils/rtl-helpers';

// Mock the feature flags
vi.mock('@/lib/flags', () => ({
  isQuickBooksEnabled: vi.fn(() => true),
  QUICKBOOKS_ENABLED: true,
}));

// Mock the organization context
vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: vi.fn(() => ({
    currentOrganization: {
      id: 'org-123',
      name: 'Test Organization',
    },
    isLoading: false,
  })),
}));

// Mock the QuickBooks access hook (used for permission checking)
const mockUseQuickBooksAccess = vi.fn(() => ({
  data: true, // Has permission by default
  isLoading: false,
}));

vi.mock('@/hooks/useQuickBooksAccess', () => ({
  useQuickBooksAccess: () => mockUseQuickBooksAccess(),
}));

// Mock the QuickBooks service
const mockGetConnectionStatus = vi.fn();
const mockGenerateQuickBooksAuthUrl = vi.fn();
const mockUpdateConnection = vi.fn();
const mockIsQuickBooksConfigured = vi.fn();

vi.mock('@/services/quickbooks', () => ({
  getConnectionStatus: (...args: unknown[]) => mockGetConnectionStatus(...args),
  generateQuickBooksAuthUrl: (...args: unknown[]) => mockGenerateQuickBooksAuthUrl(...args),
  updateQuickBooksConnection: (...args: unknown[]) => mockUpdateConnection(...args),
  isQuickBooksConfigured: () => mockIsQuickBooksConfigured(),
}));

import { QuickBooksIntegration } from '@/features/organization/components/QuickBooksIntegration';
import { isQuickBooksEnabled } from '@/lib/flags';
import { renderWithQuickBooksProviders } from '@/services/quickbooks/quickbooksTestUtils';

const renderComponent = (
  props: { currentUserRole: 'owner' | 'admin' | 'member' } = { currentUserRole: 'admin' },
) =>
  renderWithQuickBooksProviders(<QuickBooksIntegration {...props} />);

describe('QuickBooksIntegration Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsQuickBooksConfigured.mockReturnValue(true);
    mockGetConnectionStatus.mockResolvedValue({
      isConnected: false,
    });
    // Reset permission mock to true (has access)
    mockUseQuickBooksAccess.mockReturnValue({
      data: true,
      isLoading: false,
    });
  });

  describe('Visibility', () => {
    it('should render for users with manage permission regardless of feature flag', async () => {
      vi.mocked(isQuickBooksEnabled).mockReturnValue(false);

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText('QuickBooks Online')).toBeInTheDocument();
      });
    });
  });

  describe('Permission Checks', () => {
    it('should not render for users without can_manage_quickbooks permission', () => {
      // User does not have QuickBooks permission
      mockUseQuickBooksAccess.mockReturnValue({
        data: false,
        isLoading: false,
      });
      
      const { container } = renderComponent();
      
      expect(container).toBeEmptyDOMElement();
    });
  });

  describe('Configuration Check', () => {
    it('should show configuration warning when not configured', async () => {
      mockIsQuickBooksConfigured.mockReturnValue(false);
      
      renderComponent();
      
      await waitFor(() => {
        expect(screen.getByText('Not configured')).toBeInTheDocument();
      });
    });
  });

  describe('Not Connected State', () => {
    it('should show connect button when not connected', async () => {
      mockGetConnectionStatus.mockResolvedValue({
        isConnected: false,
      });
      
      renderComponent();
      
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^Connect$/ })).toBeInTheDocument();
      });
    });

    it('should initiate OAuth flow on connect click', async () => {
      const mockAuthUrl = 'https://oauth.intuit.com/authorize?...';
      mockGenerateQuickBooksAuthUrl.mockResolvedValue(mockAuthUrl);
      
      // Mock window.location
      const locationSpy = vi.spyOn(window, 'location', 'get');
      const mockLocation = { href: '' };
      locationSpy.mockReturnValue(mockLocation as Location);
      
      mockGetConnectionStatus.mockResolvedValue({
        isConnected: false,
      });
      
      renderComponent();
      
      await clickButtonWhenReady(/^Connect$/);
      
      await waitFor(() => {
        expect(mockGenerateQuickBooksAuthUrl).toHaveBeenCalled();
      });
      
      locationSpy.mockRestore();
    });
  });

  describe('Connected State', () => {
    beforeEach(() => {
      mockGetConnectionStatus.mockResolvedValue({
        isConnected: true,
        realmId: 'realm-123',
        connectionId: 'confirmed-id',
        connectedAt: new Date().toISOString(),
        isAccessTokenValid: true,
        isRefreshTokenValid: true,
      });
    });

    it('should show connected status when connected', async () => {
      renderComponent();
      
      await waitFor(() => {
        // Use getAllByText since there are multiple "Connected" texts (badge and date)
        const connectedTexts = screen.getAllByText(/Connected/i);
        expect(connectedTexts.length).toBeGreaterThan(0);
        // Check that the badge with "Connected" exists
        expect(connectedTexts[0]).toBeInTheDocument();
      });
    });

    it('should show disconnect button when connected', async () => {
      renderComponent();
      
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Disconnect/i })).toBeInTheDocument();
      });
    });

    it('should show management link when connected', async () => {
      renderComponent();
      
      await waitFor(() => {
        expect(screen.getByRole('link', { name: /manage quickbooks connections/i })).toBeInTheDocument();
      });
    });
  });

  it('requires explicit mapping reset before activating a different company', async () => {
    mockGetConnectionStatus.mockResolvedValue({
      isConnected: false, connectionId: 'new-id', companyName: 'Acme', environment: 'sandbox',
      reviewState: 'review', canConfirm: true, switching: true, mappingCount: 2,
    });
    mockUpdateConnection.mockResolvedValue('confirmed');
    renderComponent();
    expect(await screen.findByText('Acme · Sandbox')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use this company' })).toBeDisabled();
    expect(mockUpdateConnection).not.toHaveBeenCalled();
    screen.getByRole('checkbox').click();
    await clickButtonWhenReady(/^Use this company$/);
    await waitFor(() => expect(mockUpdateConnection).toHaveBeenCalledWith('org-123', 'new-id', 'confirm', true));
  });

  it('shows a retry action instead of inviting another authorization during revocation', async () => {
    mockGetConnectionStatus.mockResolvedValue({ isConnected: false, connectionId: 'old-id', reviewState: 'revoking' });
    mockUpdateConnection.mockResolvedValue('revoked');
    renderComponent();
    await clickButtonWhenReady(/Retry revocation/);
    await waitFor(() => expect(mockUpdateConnection).toHaveBeenCalledWith('org-123', 'old-id', 'revoke', false));
    expect(mockGenerateQuickBooksAuthUrl).not.toHaveBeenCalled();
  });

  it('can cancel disconnect without contacting Intuit', async () => {
    mockGetConnectionStatus.mockResolvedValue({ isConnected: true, connectionId: 'active-id', companyName: 'Acme' });
    renderComponent();
    await clickButtonWhenReady(/^Disconnect$/);
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Disconnect Acme?');
    await clickButtonWhenReady(/^Cancel$/);
    expect(mockUpdateConnection).not.toHaveBeenCalled();
  });

  describe('Token Expiration', () => {
    it('should show reconnect button when refresh token is expired', async () => {
      mockGetConnectionStatus.mockResolvedValue({
        isConnected: true,
        realmId: 'realm-123',
        isAccessTokenValid: false,
        isRefreshTokenValid: false,
      });
      
      renderComponent();
      
      await waitFor(() => {
        expect(screen.getByText(/authorization expired/i)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Reconnect/i })).toBeInTheDocument();
      });
    });
  });

  // Note: OAuth callback handling tests are in Organization.test.tsx
  // since that functionality moved to the page level
});
