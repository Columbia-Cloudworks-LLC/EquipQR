import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import ProtectedRoute from './ProtectedRoute';

// Mock useAuth hook
const mockUseAuth = vi.fn();

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => mockUseAuth(),
}));

// Mock Navigate component
const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    Navigate: ({ to, replace }: { to: string; replace?: boolean }) => {
      mockNavigate(to, replace);
      return <div data-testid="navigate">Navigate to {to}</div>;
    },
  };
});

describe('ProtectedRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const renderProtectedRoute = (children: React.ReactNode = <div>Protected Content</div>) => {
    return render(
      <MemoryRouter>
        <ProtectedRoute>{children}</ProtectedRoute>
      </MemoryRouter>
    );
  };

  it('should show a page skeleton when auth is loading', () => {
    mockUseAuth.mockReturnValue({
      user: null,
      isLoading: true,
    });

    renderProtectedRoute();

    expect(
      screen.getByRole('status', { name: /checking authentication/i, hidden: true })
    ).toBeInTheDocument();
    expect(screen.getByRole('status', { name: /loading page content/i })).toBeInTheDocument();
    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
  });

  it('should render a custom loading fallback when provided', () => {
    mockUseAuth.mockReturnValue({
      user: null,
      isLoading: true,
    });

    render(
      <MemoryRouter>
        <ProtectedRoute loadingFallback={<div>Dashboard shell loading</div>}>
          <div>Protected Content</div>
        </ProtectedRoute>
      </MemoryRouter>
    );

    expect(screen.getByText('Dashboard shell loading')).toBeInTheDocument();
    expect(
      screen.queryByRole('status', { name: /checking authentication/i, hidden: true })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
  });

  it('should redirect to auth when user is not authenticated', () => {
    mockUseAuth.mockReturnValue({
      user: null,
      isLoading: false,
    });

    renderProtectedRoute();

    expect(mockNavigate).toHaveBeenCalledWith('/auth', true);
    expect(screen.getByTestId('navigate')).toHaveTextContent('Navigate to /auth');
    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
  });

  it.each([
    ['/dashboard/organization?from=help#data', '/dashboard/organization?from=help#data'],
    ['/dashboard/settings#security', '/dashboard/settings#security'],
    ['/dashboard/organization#access_token=example', '/dashboard/organization'],
    ['/dashboard#unknown', '/dashboard'],
  ])('retains only known settings anchors on %s', (url, expected) => {
    mockUseAuth.mockReturnValue({ user: null, isLoading: false });
    sessionStorage.removeItem('pendingRedirect');
    render(
      <MemoryRouter initialEntries={[url]}>
        <ProtectedRoute><div>Protected</div></ProtectedRoute>
      </MemoryRouter>,
    );
    expect(sessionStorage.getItem('pendingRedirect')).toBe(expected);
    sessionStorage.removeItem('pendingRedirect');
  });

  it.each([
    ['/dashboard/organization?from=help#data', '/auth?next=%2Fdashboard%2Forganization%3Ffrom%3Dhelp%23data'],
    ['/dashboard/settings?code=example', '/auth'],
    ['/invitation/private', '/auth'],
  ])('keeps ordinary dashboard destinations only if storage is blocked on %s', (url, target) => {
    mockUseAuth.mockReturnValue({ user: null, isLoading: false });
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    try {
      render(
        <MemoryRouter initialEntries={[url]}>
          <ProtectedRoute><div>Protected</div></ProtectedRoute>
        </MemoryRouter>,
      );
      expect(mockNavigate).toHaveBeenCalledWith(target, true);
    } finally {
      blocked.mockRestore();
    }
  });

  it('should render children when user is authenticated', () => {
    const mockUser = {
      id: 'user-1',
      email: 'test@example.com',
    };

    mockUseAuth.mockReturnValue({
      user: mockUser,
      isLoading: false,
    });

    renderProtectedRoute();

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('should handle user state changes correctly', () => {
    // Initially not authenticated
    mockUseAuth.mockReturnValue({
      user: null,
      isLoading: false,
    });

    const { rerender } = renderProtectedRoute();

    expect(mockNavigate).toHaveBeenCalledWith('/auth', true);

    // Simulate user authentication
    mockUseAuth.mockReturnValue({
      user: { id: 'user-1', email: 'test@example.com' },
      isLoading: false,
    });

    rerender(
      <MemoryRouter>
        <ProtectedRoute>
          <div>Protected Content</div>
        </ProtectedRoute>
      </MemoryRouter>
    );

    expect(screen.getByText('Protected Content')).toBeInTheDocument();
  });

  it('should handle loading to authenticated transition', () => {
    // Initially loading
    mockUseAuth.mockReturnValue({
      user: null,
      isLoading: true,
    });

    const { rerender } = renderProtectedRoute();

    expect(
      screen.getByRole('status', { name: /checking authentication/i, hidden: true })
    ).toBeInTheDocument();
    expect(screen.getByRole('status', { name: /loading page content/i })).toBeInTheDocument();

    // Transition to authenticated
    mockUseAuth.mockReturnValue({
      user: { id: 'user-1', email: 'test@example.com' },
      isLoading: false,
    });

    rerender(
      <MemoryRouter>
        <ProtectedRoute>
          <div>Protected Content</div>
        </ProtectedRoute>
      </MemoryRouter>
    );

    expect(screen.queryByRole('status', { hidden: true })).not.toBeInTheDocument();
    expect(screen.getByText('Protected Content')).toBeInTheDocument();
  });

  it('should handle loading to unauthenticated transition', () => {
    // Initially loading
    mockUseAuth.mockReturnValue({
      user: null,
      isLoading: true,
    });

    const { rerender } = renderProtectedRoute();

    expect(
      screen.getByRole('status', { name: /checking authentication/i, hidden: true })
    ).toBeInTheDocument();
    expect(screen.getByRole('status', { name: /loading page content/i })).toBeInTheDocument();

    // Transition to unauthenticated
    mockUseAuth.mockReturnValue({
      user: null,
      isLoading: false,
    });

    rerender(
      <MemoryRouter>
        <ProtectedRoute>
          <div>Protected Content</div>
        </ProtectedRoute>
      </MemoryRouter>
    );

    expect(screen.queryByRole('status', { hidden: true })).not.toBeInTheDocument();
    expect(mockNavigate).toHaveBeenCalledWith('/auth', true);
  });
});