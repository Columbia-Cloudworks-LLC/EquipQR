import React from 'react';
import { Loader2 } from 'lucide-react';
import { Navigate, useLocation } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useProductOnboardingStatus } from '@/features/onboarding/hooks/useProductOnboarding';

const GETTING_STARTED_PATH = '/dashboard/onboarding/getting-started';

interface ProductOnboardingGuardProps {
  children: React.ReactNode;
  loadingFallback?: React.ReactNode;
}

/**
 * Redirects org owners/admins who have not completed product onboarding
 * to the getting-started wizard. Non-admins bypass this guard.
 */
const ProductOnboardingGuard: React.FC<ProductOnboardingGuardProps> = ({
  children,
  loadingFallback,
}) => {
  const location = useLocation();
  const { organizationId, isLoading: orgContextLoading } = useOrganization();
  const { data: status, isLoading, isError, isPending, isFetched, fetchStatus } =
    useProductOnboardingStatus();

  // Setup is still required for operations. Help and settings remain reachable.
  const path = location.pathname.replace(/\/$/, '');
  if (path === GETTING_STARTED_PATH || path === '/dashboard/support' ||
    path === '/dashboard/settings' || path === '/dashboard/organization/settings') {
    return <>{children}</>;
  }

  // With no connection the check cannot run at all (the query is paused, not
  // loading). Waiting for it would lock a technician out of the whole
  // dashboard until they find signal, so let them through; the check runs
  // again as soon as the connection is back.
  const cannotCheckOffline = fetchStatus === 'paused' && !status;

  const onboardingCheckPending =
    orgContextLoading ||
    (Boolean(organizationId) &&
      !cannotCheckOffline &&
      (isPending || isLoading || (!isFetched && !isError)));

  if (onboardingCheckPending) {
    if (loadingFallback) {
      return <>{loadingFallback}</>;
    }
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2
          className="h-8 w-8 animate-spin text-muted-foreground"
          aria-label="Checking onboarding status"
        />
      </div>
    );
  }

  if (isError || !status) {
    return <>{children}</>;
  }

  if (status.needs_onboarding && status.is_org_admin) {
    return <Navigate to={GETTING_STARTED_PATH} replace state={{ from: location.pathname + location.search + location.hash, organizationId }} />;
  }

  return <>{children}</>;
};

export default ProductOnboardingGuard;
