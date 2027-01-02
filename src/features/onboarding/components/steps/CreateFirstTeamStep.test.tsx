import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { CreateFirstTeamStep } from './CreateFirstTeamStep';

const shop = vi.hoisted(() => ({ id: 'org', userStatus: 'active', userRole: 'owner', memberCount: 1 }));
const create = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrganization: shop }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'owner' } }) }));
vi.mock('@/features/teams/hooks/useTeamManagement', () => ({
  useTeamMutations: () => ({ createTeamWithCreator: { mutateAsync: create } }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/features/teams/components/TeamCreateFields', () => ({
  TeamCreateFields: () => <div>Custom team fields</div>,
}));

it('creates a real equipment team on confirmation, with no employee or billing prerequisite', async () => {
  shop.memberCount = 1;
  create.mockResolvedValue({ id: 'created', name: 'My shop' });
  const next = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <CreateFirstTeamStep onTeamCreated={next} />
  </QueryClientProvider>);
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Continue with My shop' }));
  await waitFor(() => expect(next).toHaveBeenCalledWith('created'));
  expect(create).toHaveBeenCalledWith({
    creatorId: 'owner', teamData: expect.objectContaining({ name: 'My shop', organization_id: 'org', customer_id: null }),
  });
});

it('uses the regular team form for a shop with two active accounts', () => {
  shop.memberCount = 2;
  render(<QueryClientProvider client={new QueryClient()}>
    <CreateFirstTeamStep onTeamCreated={vi.fn()} />
  </QueryClientProvider>);
  expect(screen.getByText('Custom team fields')).toBeVisible();
  expect(screen.queryByText('Continue with My shop')).toBeNull();
});
