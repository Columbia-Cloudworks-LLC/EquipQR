import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import Page from '@/components/layout/Page';
import PageHeader from '@/components/layout/PageHeader';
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
import { useEquipmentList } from '@/features/equipment/hooks/useEquipment';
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
  const { organizationId } = useOrganization();
  const { state } = useLocation();
  const from = state?.from;
  const destination = state?.organizationId === organizationId &&
    typeof from === 'string' && /^\/dashboard(?:[/?#]|$)/.test(from) &&
    !from.startsWith('/dashboard/onboarding/') ? from : '/dashboard';
  const completeOnboarding = useCompleteProductOnboarding();
  const {
    data: status,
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

  const shouldPreloadEquipment =
    step === 3 && !equipmentId && (status?.equipment_count ?? 0) > 0;
  const { data: equipmentListResult, isLoading: loadingEquipment, refetch: retryEquipment } = useEquipmentList(
    organizationId ?? undefined,
    {},
    { pageSize: 1, sortField: 'created_at', sortDirection: 'desc' },
    { enabled: shouldPreloadEquipment },
  );

  useEffect(() => {
    const firstEquipment = equipmentListResult?.data?.[0];
    if (firstEquipment && !equipmentId) {
      setEquipmentId(firstEquipment.id);
      setEquipmentName(firstEquipment.name);
    }
  }, [equipmentListResult, equipmentId]);

  const handleFinish = useCallback(async () => {
    try {
      await completeOnboarding.mutateAsync();
      toast({
        title: 'Setup complete',
        description: 'Your organization is ready. Scan the QR code you printed to try it in the field.',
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

  if (!status.is_org_admin || !status.needs_onboarding) {
    return <Navigate to={destination} replace />;
  }

  return (
    <Page maxWidth="2xl" padding="responsive" data-testid="getting-started-onboarding">
      <PageHeader
        title="Set up your first machine"
        description="Create a team, add the machine, then attach its QR label."
      />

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
              <span>{label}</span>
            </div>
          );
        })}
      </div>

      {step === 1 && (
        <CreateFirstTeamStep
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
          }}
        />
      )}

      {step === 3 && !equipmentId && (
        loadingEquipment || equipmentListResult?.data?.[0] ? (
          <p role="status">Loading your machine…</p>
        ) : (
          <div role="alert" className="space-y-3">
            <p>We couldn’t load the machine for this label. Check your connection and try again.</p>
            <Button onClick={() => void retryEquipment()}>Retry loading machine</Button>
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
