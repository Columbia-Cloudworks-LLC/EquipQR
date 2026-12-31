import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { InventoryAccessGuard } from './InventoryAccessGuard';

vi.mock('@/features/inventory/hooks/useInventoryAccess', () => ({
  useInventoryAccess: vi.fn(),
}));

import { useInventoryAccess } from '@/features/inventory/hooks/useInventoryAccess';

describe('InventoryAccessGuard', () => {
  it('shows loading state while access is resolving', () => {
    vi.mocked(useInventoryAccess).mockReturnValue({
      canView: false,
      canEdit: false,
      isPartsManager: false,
      isPartsConsumer: false,
      isLoading: true,
      currentOrganization: null,
    });

    render(
      <InventoryAccessGuard>
        <div>Protected content</div>
      </InventoryAccessGuard>,
    );

    expect(screen.getByLabelText(/checking inventory access/i)).toBeInTheDocument();
    expect(screen.queryByText('Protected content')).not.toBeInTheDocument();
  });

  it('offers retry and keeps inventory private when a grant cannot be checked', () => {
    const retryAccess = vi.fn();
    vi.mocked(useInventoryAccess).mockReturnValue({
      canView: false, canEdit: false, isPartsManager: false, isPartsConsumer: false,
      currentOrganization: null, isLoading: false, retryAccess,
    });
    render(<InventoryAccessGuard>Protected content</InventoryAccessGuard>);
    expect(screen.queryByText('Protected content')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(retryAccess).toHaveBeenCalledOnce();
  });

  it('renders access denied when user cannot view inventory', () => {
    vi.mocked(useInventoryAccess).mockReturnValue({
      canView: false,
      canEdit: false,
      isPartsManager: false,
      isPartsConsumer: false,
      isLoading: false,
      currentOrganization: null,
    });

    render(
      <MemoryRouter>
        <InventoryAccessGuard>
          <div>Protected content</div>
        </InventoryAccessGuard>
      </MemoryRouter>,
    );

    expect(screen.getByRole('link')).toHaveAttribute('href', '/dashboard/inventory/receiving');
    expect(screen.getByText(/inventory access required/i)).toBeInTheDocument();
    expect(screen.getByText(/parts consumer or parts manager access/i)).toBeInTheDocument();
    expect(screen.queryByText('Protected content')).not.toBeInTheDocument();
  });

  it('renders children when user can view inventory', () => {
    vi.mocked(useInventoryAccess).mockReturnValue({
      canView: true,
      canEdit: false,
      isPartsManager: false,
      isPartsConsumer: true,
      isLoading: false,
      currentOrganization: null,
    });

    render(
      <InventoryAccessGuard>
        <div>Protected content</div>
      </InventoryAccessGuard>,
    );

    expect(screen.getByText('Protected content')).toBeInTheDocument();
  });
});
