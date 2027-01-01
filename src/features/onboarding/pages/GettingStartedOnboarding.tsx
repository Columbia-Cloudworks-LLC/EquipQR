import { isSingleUserShop } from '@/utils/singleUserShop';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import Page from '@/components/layout/Page';
import PageHeader from '@/components/layout/PageHeader';
import { InvitationInbox } from '@/features/organization/components/InvitationInbox';
import { useAuth } from '@/hooks/useAuth';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useAppToast } from '@/hooks/useAppToast';
import { useOrganization } from '@/contexts/OrganizationContext';
import { CreateFirstTeamStep } from '@/features/onboarding/components/steps/CreateFirstTeamStep';
import { CreateFirstEquipmentStep } from '@/features/onboarding/components/steps/CreateFirstEquipmentStep';
import { QRCodeOnboardingStep } from '@/features/onboarding/components/steps/QRCodeOnboardingStep';
import {
  useCompleteProductOnboarding,
  useProductOnboardingStatus,
} from '@/features/onboarding/hooks/useProductOnboarding';
import { useEquipmentById, useEquipmentList } from '@/features/equipment/hooks/useEquipment';
import { useTeams } from '@/features/teams/hooks/useTeams';
import { cn } from '@/lib/utils';

const STEP_LABELS = ['Create your first team', 'Add your first equipment', 'Affix the QR code'] as const;

function resolveInitialStep(teamsCount: number, equipmentCount: number): number {
  if (teamsCount === 0) {
    return 1;
  }
  if (equipmentCount === 0) {
    return 2;
  }
  return 3;
}

const GettingStartedOnboarding = () => {
  useDocumentTitle('Getting Started');
  const navigate = useNavigate();
  const { toast } = useAppToast();
  const { user } = useAuth();
  const { organizationId, currentOrganization } = useOrganization();
  const solo = isSingleUserShop(currentOrganization);
  const { state, pathname } = useLocation();
  const labelId = state?.organizationId === organizationId && typeof state?.labelId === 'string'
    ? state.labelId : undefined;
  const from = state?.from;
  const destination = state?.organizationId === organizationId &&
    typeof from === 'string' && /^\/dashboard(?:[/?#]|$)/.test(from) &&
    !from.startsWith('/dashboard/onboarding/') ? from : '/dashboard';
  const completeOnboarding = useCompleteProductOnboarding();
  const {
    data: status,
    fetchStatus,
    isLoading,
    isPending,
    isFetched,
    isError,
    refetch,
  } = useProductOnboardingStatus();

  const [step, setStep] = useState(1);
  const [stepInitialized, setStepInitialized] = useState(false);
  const [teamId, setTeamId] = useState('');
  const [equipmentId, setEquipmentId] = useState('');
  const [equipmentName, setEquipmentName] = useState('');

  useEffect(() => {
    setStep(1);
    setStepInitialized(false);
    setTeamId('');
    setEquipmentId('');
    setEquipmentName('');
  }, [organizationId]);

  const initialStep = useMemo(() => {
    if (!status) {
      return 1;
    }
    return resolveInitialStep(status.teams_count, status.equipment_count);
  }, [status]);

  useEffect(() => {
    if (status && !stepInitialized) {
      setStep(initialStep);
      setStepInitialized(true);
    }
  }, [status, initialStep, stepInitialized]);

  const { teams } = useTeams();

  const resumeLabel = Boolean(labelId && status?.is_org_admin && !status.completed_at);
  const labelMachine = useEquipmentById(organizationId ?? undefined, resumeLabel ? labelId : undefined, {
    isOrgAdmin: status?.is_org_admin, enabled: resumeLabel && !equipmentId,
  });
  const shouldPreloadEquipment =
    !resumeLabel && step === 3 && !equipmentId && (status?.equipment_count ?? 0) > 0;
  const { data: equipmentListResult, isLoading: loadingEquipment, refetch: retryEquipment } = useEquipmentList(
    organizationId ?? undefined,
    {},
    { pageSize: 1, sortField: 'created_at', sortDirection: 'desc' },
    { enabled: shouldPreloadEquipment },
  );

  useEffect(() => {
    const firstEquipment = resumeLabel ? labelMachine.data : equipmentListResult?.data?.[0];
    if (firstEquipment && !equipmentId) {
      setEquipmentId(firstEquipment.id);
      setEquipmentName(firstEquipment.name);
    }
  }, [equipmentListResult, equipmentId, resumeLabel, labelMachine.data]);

  const handleFinish = useCallback(async () => {
    try {
      await completeOnboarding.mutateAsync();
      toast({
        title: 'Setup complete',
        description: 'You can print the QR label from the machine record whenever you’re ready.',
        variant: 'success',
      });
      navigate(destination, { replace: true });
    } catch (error) {
      console.error('Complete onboarding failed:', error);
      toast({
        title: 'Could not finish setup',
        description: 'Please try again.',
        variant: 'error',
      });
    }
  }, [completeOnboarding, destination, navigate, toast]);

  const statusPending = isPending || isLoading || (!isFetched && !isError);

  if (fetchStatus === 'paused' && !status) {
    return (
      <Page maxWidth="2xl">
        <PageHeader title="Setup is offline" description="Reconnect to continue setup. You can return to the dashboard while you’re offline." />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => void refetch()}>Retry setup</Button>
          <Button variant="outline" onClick={() => navigate('/dashboard', { replace: true })}>Go to dashboard</Button>
        </div>
      </Page>
    );
  }
  if (statusPending) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2
          className="h-8 w-8 animate-spin text-muted-foreground"
          aria-label="Loading onboarding"
        />
      </div>
    );
  }

  if (isError || !status) {
    return (
      <Page maxWidth="2xl">
        <PageHeader title="Setup couldn’t load" description="Check your connection and try again." />
        <Button className="mt-4" onClick={() => void refetch()}>Retry setup</Button>
      </Page>
    );
  }

  if (!status.is_org_admin || (!status.needs_onboarding && !resumeLabel)) {
    return <Navigate to={destination} replace />;
  }

  return (
    <Page maxWidth="2xl" padding="responsive" data-testid="getting-started-onboarding">
      <PageHeader
        title="Set up your first machine"
        description={solo ? "Choose where to keep your equipment, add a machine, then attach its QR label." : "Create a team, add the machine, then attach its QR label."}
      />

      {user?.id && <InvitationInbox userId={user.id} />}
      <nav aria-label="Setup help" className="flex flex-wrap items-center gap-x-5 text-sm">
        <Link className="inline-flex min-h-11 items-center underline" to="/dashboard/support">Get help</Link>
        <Link className="inline-flex min-h-11 items-center underline" to="/dashboard/settings">Account settings</Link>
        <Link className="inline-flex min-h-11 items-center underline" to="/dashboard/organization/settings">Organization settings</Link>
      </nav>
      <p className="text-xs text-muted-foreground">Return to the dashboard to resume setup. Unsaved entries won’t be kept.</p>

      <div aria-label="Setup progress" role="list" className="my-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        {STEP_LABELS.map((label, index) => {
          const stepNumber = index + 1;
          const isActive = step === stepNumber;
          const isComplete = step > stepNumber;
          return (
            <div
              key={label}
              role="listitem"
              aria-current={isActive ? 'step' : undefined}
              className={cn(
                'flex items-center gap-2 text-sm',
                isActive && 'font-medium text-foreground',
                isComplete && 'text-muted-foreground',
                !isActive && !isComplete && 'text-muted-foreground',
              )}
            >
              <span
                className={cn(
                  'flex h-7 w-7 items-center justify-center rounded-full border text-xs',
                  isActive && 'border-primary bg-primary text-primary-foreground',
                  isComplete && 'border-primary/50 bg-primary/10 text-primary',
                )}
              >
                {stepNumber}
              </span>
              <span>{solo && index === 0 ? 'Set up my shop' : label}</span>
            </div>
          );
        })}
      </div>

      {step === 1 && (
        <CreateFirstTeamStep
          key={organizationId}
          onTeamCreated={(id) => {
            setTeamId(id);
            setStep(2);
          }}
        />
      )}

      {step === 2 && (
        <CreateFirstEquipmentStep
          key={organizationId}
          defaultTeamId={teamId || teams?.[0]?.id}
          onEquipmentCreated={(id, name) => {
            setEquipmentId(id);
            setEquipmentName(name);
            setStep(3);
            // Preserve the exact machine in this history entry until the label is finished.
            navigate(pathname, { replace: true, state: { from, organizationId, labelId: id } });
          }}
        />
      )}

      {step === 3 && !equipmentId && (
        (resumeLabel ? labelMachine.isLoading || labelMachine.data : loadingEquipment || equipmentListResult?.data?.[0]) ? (
          <p role="status">Loading your machine…</p>
        ) : (
          <div role="alert" className="space-y-3">
            <p>We couldn’t load the machine for this label. Check your connection and try again.</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void (resumeLabel ? labelMachine.refetch() : retryEquipment())}>Retry loading machine</Button>
              {resumeLabel && !status.needs_onboarding && <Button variant="outline" onClick={() => navigate(destination, { replace: true })}>Return to dashboard</Button>}
            </div>
          </div>
        )
      )}

      {step === 3 && equipmentId && (
        <QRCodeOnboardingStep
          equipmentId={equipmentId}
          equipmentName={equipmentName}
          onFinish={handleFinish}
          isFinishing={completeOnboarding.isPending}
        />
      )}
    </Page>
  );
};

export default GettingStartedOnboarding;
