import { fireEvent, screen, waitFor, render, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { TestProviders } from '@vitest-harness/utils/TestProviders';
import GettingStartedOnboarding from '@/features/onboarding/pages/GettingStartedOnboarding';

const mockStatus = vi.hoisted(() => vi.fn());
const mockFollowUps = vi.hoisted(() => vi.fn());
const mockOffice = vi.hoisted(() => vi.fn());
const mockPayments = vi.hoisted(() => vi.fn());
const mockPlanning = vi.hoisted(() => vi.fn());
const mockSubmitted = vi.hoisted(() => vi.fn());
const mockOrgContext = vi.hoisted(() => ({
  organizationId: 'org-1',
  userRole: 'owner',
  userStatus: 'active',
  isSupportAccess: false,
}));
const mockQueryState = vi.hoisted(() => ({
  isLoading: false,
  isError: false,
  isPending: false,
  isFetched: true,
  fetchStatus: 'idle',
}));
const mockTeams = vi.hoisted(() => vi.fn(() => ({ teams: [] as Array<{ id: string; name: string }> })));
const mockEquipmentList = vi.hoisted(() =>
  vi.fn((...args: unknown[]) => {
    void args;
    return { data: { data: [] as Array<{ id: string; name: string }>, count: 0 } };
  }),
);
const mockCompleteMutation = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  isPending: false,
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'new-user' } }) }));
vi.mock('@/features/organization/components/InvitationInbox', () => ({
  InvitationInbox: ({ userId }: { userId: string }) => <div>Invitations for {userId}</div>,
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({
    organizationId: mockOrgContext.organizationId,
    currentOrganization: { ...mockOrgContext, id: mockOrgContext.organizationId, memberCount: 1 },
    isLoading: false,
  }),
}));

vi.mock('@/hooks/useUnifiedPermissions', () => ({ useUnifiedPermissions: () => ({ context: { userId: 'new-user' } }) }));
vi.mock('@/hooks/useBrowserOnline', () => ({ useBrowserOnline: () => true }));
vi.mock('@/features/teams/hooks/useTeamMembership', () => ({ useTeamMembership: () => ({ getUserTeamIds: () => [] }) }));
vi.mock('@/features/work-orders/hooks/useSubmittedRequests', () => ({ useSubmittedRequests: mockSubmitted }));
vi.mock('@/features/work-orders/hooks/useOfficeReview', () => ({ useOfficeQueue: mockOffice }));
vi.mock('@/features/work-orders/hooks/usePaymentFollowUp', () => ({ usePaymentQueue: mockPayments }));
vi.mock('@/features/work-orders/hooks/useWorkPlanningQueue', () => ({ useWorkPlanningQueue: mockPlanning }));
vi.mock('@/features/work-orders/hooks/useWorkFollowUpQueue', () => ({ useWorkFollowUpQueue: mockFollowUps }));

vi.mock('@/features/onboarding/hooks/useProductOnboarding', () => ({
  useProductOnboardingStatus: () => ({
    data: mockStatus(),
    fetchStatus: mockQueryState.fetchStatus,
    isLoading: mockQueryState.isLoading,
    isError: mockQueryState.isError,
    isPending: mockQueryState.isPending,
    isFetched: mockQueryState.isFetched,
  }),
  useCompleteProductOnboarding: () => mockCompleteMutation,
}));

vi.mock('@/features/teams/hooks/useTeams', () => ({
  useTeams: () => mockTeams(),
}));

vi.mock('@/features/equipment/hooks/useEquipment', () => ({
  useEquipmentById: (_org: string, id?: string) => ({ data: id ? { id, name: 'Original machine' } : undefined }),
  useEquipmentList: (...args: unknown[]) => mockEquipmentList(...args),
}));

vi.mock('@/features/onboarding/components/steps/CreateFirstTeamStep', () => ({
  CreateFirstTeamStep: () => <div data-testid="onboarding-step-create-team">Team step</div>,
}));

vi.mock('@/features/onboarding/components/steps/CreateFirstEquipmentStep', () => ({
  CreateFirstEquipmentStep: () => (
    <div data-testid="onboarding-step-create-equipment">Equipment step</div>
  ),
}));

vi.mock('@/features/onboarding/components/steps/QRCodeOnboardingStep', () => ({
  QRCodeOnboardingStep: ({ equipmentId }: { equipmentId: string }) => <div data-testid="onboarding-step-qr-code">{equipmentId}</div>,
}));

vi.mock('@/hooks/useAppToast', () => ({
  useAppToast: () => ({ toast: vi.fn() }),
}));

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-probe">{location.pathname}</div>;
}

function renderWizard(initialPath = '/dashboard/onboarding/getting-started') {
  return render(
    <TestProviders initialEntries={[initialPath]}>
      <Routes>
        <Route path="/resume" element={<Navigate to="/dashboard/onboarding/getting-started" state={{ organizationId: 'org-1', labelId: 'first-machine' }} />} />
        <Route
          path="/dashboard/onboarding/getting-started"
          element={
            <>
              <LocationProbe />
              <GettingStartedOnboarding />
            </>
          }
        />
        <Route path="/dashboard" element={<LocationProbe />} />
      </Routes>
    </TestProviders>,
  );
}

describe('GettingStartedOnboarding', () => {
  beforeEach(() => {
    mockStatus.mockReset();
    mockFollowUps.mockReset().mockReturnValue({ data: undefined });
    mockOffice.mockReset().mockReturnValue({ data: undefined });
    mockPayments.mockReset().mockReturnValue({ data: undefined });
    mockPlanning.mockReset().mockReturnValue({ data: undefined });
    mockSubmitted.mockReset().mockReturnValue({ summary: undefined });
    mockOrgContext.userRole = 'owner';
    mockOrgContext.userStatus = 'active';
    mockOrgContext.isSupportAccess = false;
    mockTeams.mockReset();
    mockTeams.mockReturnValue({ teams: [] });
    mockEquipmentList.mockReset();
    mockEquipmentList.mockReturnValue({ data: { data: [], count: 0 } });
    mockOrgContext.organizationId = 'org-1';
    mockQueryState.isLoading = false;
    mockQueryState.isError = false;
    mockQueryState.isPending = false;
    mockQueryState.isFetched = true;
    mockQueryState.fetchStatus = 'idle';
  });

  describe('work waiting behind required setup', () => {
    const existingShop = { needs_onboarding: true, is_org_admin: true, teams_count: 0, equipment_count: 7, completed_at: null };
    const region = { name: 'Work order follow-ups' };
    const due = {
      title: 'Inspect hydraulic leak', equipment_name: 'Loader 8', assignee_id: 'new-user', needs_check: true,
    };

    it.each(['owner', 'admin'])('shows an exact read-only reminder to an active %s before creating a team', role => {
      mockOrgContext.userRole = role;
      mockStatus.mockReturnValue(existingShop);
      mockSubmitted.mockReturnValue({ summary: { counts: { total: 1, pm: 0 } } });
      mockPlanning.mockReturnValue({ data: { total: 2, starts: 1 } });
      const later = { ...due, title: 'Future check', needs_check: false };
      mockFollowUps.mockReturnValue({ data: { due: 1, total: 2, rows: [later, due] } });
      renderWizard();
      expect(mockFollowUps).toHaveBeenCalledWith(1, false);
      expect(mockPlanning).toHaveBeenCalledWith(1, false);
      expect(mockSubmitted).toHaveBeenCalledWith({
        organization: expect.objectContaining({ id: 'org-1', userRole: role }),
        user: { userId: 'new-user' }, userTeamIds: [], selectedTeamId: null,
      }, true);
      expect(screen.getByText('Finish shop setup')).toBeVisible();
      expect(screen.getByText(/Your shop already has equipment/)).toBeVisible();
      const notice = screen.getByRole('region', region);
      expect(notice).toHaveTextContent('Work order follow-ups · 1 due · 2 total');
      expect(notice).toHaveTextContent('Inspect hydraulic leak');
      expect(notice).toHaveTextContent('1 submitted request');
      expect(notice).toHaveTextContent('2 jobs need planning · 1 start to confirm');
      expect(notice).toHaveTextContent('Loader 8 · Assigned to you');
      expect(notice).not.toHaveTextContent('Future check');
      expect(notice).toHaveTextContent('Finish setup, then open Home and select Review planning and Review follow-ups.');
      expect(within(notice).queryByRole('link')).toBeNull();
      expect(within(notice).queryByRole('button')).toBeNull();
      expect(screen.getByTestId('onboarding-step-create-team')).toBeVisible();
    });

    it.each([
      { userRole: 'member' }, { userStatus: 'inactive' }, { isSupportAccess: true },
    ])('does not request shop data outside the active admin scope (%j)', overrides => {
      Object.assign(mockOrgContext, overrides);
      mockStatus.mockReturnValue(existingShop);
      renderWizard();
      expect(mockFollowUps).not.toHaveBeenCalled();
      expect(mockOffice).not.toHaveBeenCalled();
      expect(mockPayments).not.toHaveBeenCalled();
      expect(mockPlanning).not.toHaveBeenCalled();
      expect(mockSubmitted).not.toHaveBeenCalled();
      expect(screen.queryByRole('region', { name: /Work order follow-ups|Work waiting for review/ })).toBeNull();
    });

    it.each([undefined, { total: 0, due: 0, rows: [] }])('stays quiet with no visible follow-ups (%j)', data => {
      mockStatus.mockReturnValue(existingShop);
      mockFollowUps.mockReturnValue({ data });
      renderWizard();
      expect(screen.queryByRole('region', { name: /Work order follow-ups|Work waiting for review/ })).toBeNull();
    });

    it('shows future checks without calling one due', () => {
      mockStatus.mockReturnValue(existingShop);
      mockFollowUps.mockReturnValue({ data: { due: 0, total: 1, rows: [{ ...due, needs_check: false }] } });
      renderWizard();
      const notice = screen.getByRole('region', region);
      expect(notice).toHaveTextContent('0 due · 1 total');
      expect(notice).not.toHaveTextContent(due.title);
    });

    it('shows submitted and planning counts independently when no follow-ups are due', () => {
      mockStatus.mockReturnValue(existingShop);
      mockSubmitted.mockReturnValue({ summary: { counts: { total: 2, pm: 1 } } });
      mockPlanning.mockReturnValue({ data: { total: 1 } });
      renderWizard();
      const notice = screen.getByRole('region', { name: 'Work waiting for review' });
      expect(notice).toHaveTextContent('2 submitted requests · 1 PM');
      expect(notice).toHaveTextContent('1 job needs planning');
      expect(notice).toHaveTextContent('Finish setup, then open Home and select Review planning.');
      expect(notice).not.toHaveTextContent(/Review follow-ups|3 total/);
    });

    it('keeps pending invoices visible even when all jobs are reviewed', () => {
      mockStatus.mockReturnValue(existingShop);
      mockOffice.mockReturnValue({ data: { total: 3, reviews: 0, deliveries: 3 } });
      renderWizard();
      expect(mockOffice).toHaveBeenCalledWith(1, false);
      const notice = screen.getByRole('region', { name: 'Work waiting for review' });
      expect(notice).toHaveTextContent('Completed work · 0 to review · 3 awaiting invoice delivery');
      expect(notice).toHaveTextContent('Finish setup, then open Home and select Review completed work.');
      expect(within(notice).queryByRole('link')).toBeNull();
    });

    it('keeps delivered invoices distinct from completed review during setup', () => {
      mockStatus.mockReturnValue(existingShop);
      mockPayments.mockReturnValue({ data: { total: 3, due: 1 } });
      renderWizard();
      expect(mockPayments).toHaveBeenCalledWith(1, false);
      const notice = screen.getByRole('region', { name: 'Work waiting for review' });
      expect(notice).toHaveTextContent('Payment follow-up · 1 to check now · 3 total');
      expect(notice).toHaveTextContent('Finish setup, then open Home and select Review payments.');
      expect(within(notice).queryByRole('link')).toBeNull();
    });

    it('retains available counts on partial failure and retries just the missing ones', () => {
      const retryPayments = vi.fn();
      mockPayments.mockReturnValue({ isError: true, data: { total: 6, due: 5 }, refetch: retryPayments });
      const retrySubmitted = vi.fn();
      const retryPlanning = vi.fn();
      const retryFollowUps = vi.fn();
      mockStatus.mockReturnValue(existingShop);
      mockSubmitted.mockReturnValue({ summary: { counts: undefined }, refetch: retrySubmitted });
      mockPlanning.mockReturnValue({ isError: true, data: { total: 3 }, refetch: retryPlanning });
      mockFollowUps.mockReturnValue({ data: { due: 1, total: 1, rows: [due] }, refetch: retryFollowUps });
      renderWizard();
      const notice = screen.getByRole('region', region);
      expect(notice).toHaveTextContent('1 due · 1 total');
      expect(notice).toHaveTextContent('Could not count submitted requests.');
      expect(notice).toHaveTextContent('Could not count jobs needing planning.');
      expect(notice).not.toHaveTextContent('3 jobs need planning');
      fireEvent.click(within(notice).getByRole('button', { name: 'Retry missing counts' }));
      expect(retrySubmitted).toHaveBeenCalledOnce();
      expect(retryPayments).toHaveBeenCalledOnce();
      expect(notice).toHaveTextContent('Could not count payment follow-ups.');
      expect(notice).not.toHaveTextContent('5 to check now');
      expect(retryPlanning).toHaveBeenCalledOnce();
      expect(retryFollowUps).not.toHaveBeenCalled();
    });

    it('retries only the failed read and withholds stale counts and job details', () => {
      const refetch = vi.fn();
      mockStatus.mockReturnValue(existingShop);
      mockFollowUps.mockReturnValue({ data: { due: 1, total: 1, rows: [due] }, isError: true, refetch });
      renderWizard();
      const notice = screen.getByRole('region', { name: 'Work waiting for review' });
      expect(notice).toHaveTextContent('Could not load work order follow-ups.');
      expect(notice).not.toHaveTextContent(/1 due|Inspect hydraulic leak/);
      fireEvent.click(within(notice).getByRole('button', { name: 'Retry missing counts' }));
      expect(refetch).toHaveBeenCalledOnce();
      expect(screen.getByTestId('onboarding-step-create-team')).toBeVisible();
    });
  });

  it('offers recovery instead of a spinner while offline without a saved status', () => {
    mockQueryState.isPending = true;
    mockQueryState.isFetched = false;
    mockQueryState.fetchStatus = 'paused';
    renderWizard();
    expect(screen.getByRole('button', { name: 'Retry setup' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Go to dashboard' })).toBeVisible();
    expect(screen.queryByLabelText('Loading onboarding')).toBeNull();
  });

  it('offers invitations before a new user has created a team', () => {
    mockStatus.mockReturnValue({ needs_onboarding: true, is_org_admin: true, teams_count: 0, equipment_count: 0 });
    renderWizard();
    expect(mockFollowUps).not.toHaveBeenCalled();
    expect(mockPlanning).not.toHaveBeenCalled();
    expect(mockSubmitted).not.toHaveBeenCalled();
    expect(mockOffice).not.toHaveBeenCalled();
    expect(mockPayments).not.toHaveBeenCalled();
    expect(screen.getByText('Set up your first machine')).toBeVisible();
    expect(screen.getByText('Invitations for new-user')).toBeVisible();
    expect(screen.getByTestId('onboarding-step-create-team')).toBeVisible();
  });

  it('redirects non-admin members to dashboard', async () => {
    mockStatus.mockReturnValue({
      needs_onboarding: false,
      is_org_admin: false,
      teams_count: 0,
      equipment_count: 0,
      completed_at: null,
    });

    renderWizard();

    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent(/^\/dashboard$/);
    });
    expect(screen.queryByTestId('getting-started-onboarding')).not.toBeInTheDocument();
  });

  it('redirects established org admins to dashboard', async () => {
    mockStatus.mockReturnValue({
      needs_onboarding: false,
      is_org_admin: true,
      teams_count: 2,
      equipment_count: 3,
      completed_at: null,
    });

    renderWizard();

    await waitFor(() => {
      expect(screen.getByTestId('location-probe')).toHaveTextContent(/^\/dashboard$/);
    });
  });

  it('resumes the exact machine on reload after setup counts become positive', async () => {
    mockStatus.mockReturnValue({ needs_onboarding: false, is_org_admin: true,
      teams_count: 1, equipment_count: 2, completed_at: null });
    mockEquipmentList.mockReturnValue({ data: { data: [{ id: 'newer', name: 'Newer' }], count: 2 } });
    renderWizard('/resume');
    expect(await screen.findByTestId('onboarding-step-qr-code')).toHaveTextContent('first-machine');
    expect(mockFollowUps).not.toHaveBeenCalled();
  });

  it('offers recovery if a previously saved machine cannot be found', async () => {
    mockStatus.mockReturnValue({ needs_onboarding: true, is_org_admin: true, teams_count: 1, equipment_count: 1 });
    renderWizard();
    expect(await screen.findByRole('button', { name: 'Retry loading machine' })).toBeInTheDocument();
  });

  it('starts at equipment step for partial setup with teams only', async () => {
    mockStatus.mockReturnValue({
      needs_onboarding: true,
      is_org_admin: true,
      teams_count: 1,
      equipment_count: 0,
      completed_at: null,
    });
    mockTeams.mockReturnValue({
      teams: [{ id: 'team-1', name: 'Field Crew' }],
    });

    renderWizard();

    await waitFor(() => {
      expect(screen.getByTestId('onboarding-step-create-equipment')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('onboarding-step-create-team')).not.toBeInTheDocument();
  });
});
