import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CreateFirstTeamStep } from './components/steps/CreateFirstTeamStep';
import CreateTeamDialog from '@/features/teams/components/CreateTeamDialog';

const { create, createTeam, toast } = vi.hoisted(() => ({ create: vi.fn(), createTeam: vi.fn(), toast: vi.fn() }));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrganization: { id: 'shop' } }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'owner' } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/hooks/useGoogleMapsLoader', () => ({ useGoogleMapsLoader: () => ({ isLoaded: false }) }));
vi.mock('@/features/teams/components/TeamLocationFormFields', () => ({ TeamLocationFormFields: () => null }));
vi.mock('@/features/teams/hooks/useTeamManagement', () => ({
  useTeamMutations: () => ({ createTeamWithCreator: { mutateAsync: createTeam } }),
}));
vi.mock('@/features/teams/hooks/useCustomerAccount', () => ({
  useCustomersByOrg: () => ({ data: [] }),
  useCustomerMutations: () => ({ create: { mutateAsync: create } }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));

describe('Team setup', () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.clearAllMocks();
    create.mockResolvedValue({ id: 'customer' });
    createTeam.mockResolvedValue({ id: 'team', name: 'River Road' });
  });

  it('changes the guidance without forcing a billing account or discarding input', async () => {
    const user = userEvent.setup();
    const done = vi.fn();
    render(<CreateFirstTeamStep onTeamCreated={done} />);
    await user.click(screen.getByLabelText('Customer equipment'));
    expect(screen.getByText(/Name the team for your first customer/)).toBeVisible();
    await user.type(screen.getByLabelText(/Team Name/), 'Yard crew');
    await user.click(screen.getByLabelText('Both'));
    expect(screen.getByText(/a separate team/)).toBeVisible();
    await user.click(screen.getByLabelText('Our own fleet'));
    expect(screen.getByText(/Leave Customer Account blank/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Create Team' }));
    expect(create).not.toHaveBeenCalled();
    expect(createTeam).toHaveBeenCalledWith({
      creatorId: 'owner', teamData: expect.objectContaining({ name: 'Yard crew', organization_id: 'shop', customer_id: null }),
    });
    await waitFor(() => expect(done).toHaveBeenCalledWith('team'));
  });

  it.each(['first team', 'team dialog'])('names the customer and reuses it on retry in %s', async surface => {
    const user = userEvent.setup();
    const done = vi.fn();
    createTeam.mockRejectedValueOnce(new Error('Team save failed'));
    render(surface === 'first team'
      ? <CreateFirstTeamStep onTeamCreated={done} />
      : <CreateTeamDialog open onClose={done} organizationId="shop" />);
    await user.type(screen.getByLabelText(/Team Name/), 'River Road');
    await user.click(screen.getByRole('button', { name: 'Create new account' }));
    const name = screen.getByLabelText('Customer Account');
    await user.clear(name);
    expect(screen.getByRole('button', { name: 'Create team and customer' })).toBeDisabled();
    await user.type(name, 'River Road LLC');
    expect(screen.getByText(/This will create a customer record/)).toHaveTextContent('River Road LLC');
    await user.click(screen.getByRole('button', { name: 'Create team and customer' }));
    expect(await screen.findByText(/River Road LLC.*is saved/)).toBeVisible();
    expect(screen.getByLabelText('Customer Account')).toHaveValue('customer');
    expect(done).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Create Team' }));
    await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledTimes(1);
    expect(createTeam).toHaveBeenCalledTimes(2);
    expect(createTeam).toHaveBeenLastCalledWith({
      creatorId: 'owner', teamData: expect.objectContaining({ organization_id: 'shop', customer_id: 'customer' }),
    });
  });
});
