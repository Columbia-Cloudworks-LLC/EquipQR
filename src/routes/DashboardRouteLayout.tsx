import { SettingsProvider } from '@/contexts/SettingsContext';
import { Suspense } from 'react';
import { Routes, useLocation } from 'react-router-dom';
import { TeamProvider } from '@/contexts/TeamContext';
import { SelectedTeamProvider } from '@/contexts/SelectedTeamContext';
import { SimpleOrganizationProvider } from '@/contexts/SimpleOrganizationProvider';
import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar';
import ProtectedRoute from '@/components/auth/ProtectedRoute';
import { DashboardLoadingShell } from '@/components/layout/DashboardLoadingShell';
import WorkspaceOnboardingGuard from '@/components/auth/WorkspaceOnboardingGuard';
import ProductOnboardingGuard from '@/components/auth/ProductOnboardingGuard';
import MFAEnforcementGuard from '@/components/auth/MFAEnforcementGuard';
import IdleSessionTimeoutGuard from '@/components/auth/IdleSessionTimeoutGuard';
import { GoogleReviewPrompt } from '@/features/reviews/components/GoogleReviewPrompt';
import { BugReportProvider } from '@/features/tickets/context/BugReportContext';
import { PendingSyncBanner } from '@/features/offline-queue/components/PendingSyncBanner';
import { OfflineEquipmentDownload } from '@/features/offline-queue/components/OfflineEquipmentDownload';
import { SupportAccessBanner } from '@/features/organization/components/SupportAccessBanner';
import { DEVICE_NAVIGATION_ENABLED, OFFLINE_QUEUE_ENABLED } from '@/lib/flags';
import LegalFooter from '@/components/layout/LegalFooter';
import { PageSkeleton } from '@/components/ui/PageSkeleton';
import { AppSidebar, TopBar, BottomNav } from '@/routes/lazyDashboardPages';
import { OptionalOfflineQueueProvider } from '@/routes/OptionalOfflineQueueProvider';
import { dashboardRouteElements } from '@/routes/DashboardRoutes';
import GlobalWorkOrderLauncher from '@/features/work-orders/launcher/GlobalWorkOrderLauncher';

import { lazyWithRetry } from '@/routes/lazyWithRetry';
import { isSettingsPath } from '@/components/settings/settingsRoutes';

const NavigationShell = lazyWithRetry(() => import('@/components/navigation/NavigationShell'), 'NavigationShell');
const SettingsFrame = lazyWithRetry(() => import('@/components/settings/SettingsFrame'), 'SettingsFrame');
const BrandedTopBar = () => <TopBar />;

const authLoadingFallback = (
  <DashboardLoadingShell
    statusLabel="Checking authentication"
    message="Verifying access before opening the dashboard."
  />
);

const securityLoadingFallback = (
  <DashboardLoadingShell
    statusLabel="Checking security requirements"
    message="Verifying security requirements before opening the dashboard."
  />
);

const workspaceLoadingFallback = (
  <DashboardLoadingShell
    statusLabel="Checking workspace access"
    message="Checking workspace access before opening the dashboard."
  />
);

const onboardingLoadingFallback = (
  <DashboardLoadingShell
    statusLabel="Checking onboarding status"
    message="Checking onboarding status before opening the dashboard."
  />
);

function DashboardNotices() {
  return (
    <>
      {OFFLINE_QUEUE_ENABLED && <PendingSyncBanner />}
      <SupportAccessBanner />
    </>
  );
}

function DashboardContent() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Routes>{dashboardRouteElements}</Routes>
    </Suspense>
  );
}

function DashboardMain() {
  return (
    <>
      <DashboardNotices />
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 overflow-auto min-w-0 pb-[var(--mobile-bottom-nav-height)] scroll-pb-[var(--mobile-bottom-nav-height)] md:pb-0 md:scroll-pb-0 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <DashboardContent />
      </main>
      <LegalFooter />
    </>
  );
}

function DashboardChrome() {
  const { pathname } = useLocation();
  if (isSettingsPath(pathname)) {
    return (
      <Suspense fallback={<DashboardLoadingShell statusLabel="Loading settings" message="Opening settings." />}>
        <SettingsFrame><DashboardMain /></SettingsFrame>
      </Suspense>
    );
  }
  return (
    <>
      <Suspense
        fallback={
          <div className="hidden w-64 border-r bg-sidebar md:block">
            <div className="animate-pulse h-full bg-sidebar-accent/20" />
          </div>
        }
      >
        <AppSidebar />
      </Suspense>
      <SidebarInset className="flex-1 min-w-0">
        <Suspense
          fallback={
            <div className="h-14 sm:h-16 border-b">
              <div className="animate-pulse h-full bg-muted/20" />
            </div>
          }
        >
          <BrandedTopBar />
        </Suspense>
        <DashboardMain />
      </SidebarInset>
    </>
  );
}

export const DashboardRouteLayout = () => (
  <ProtectedRoute loadingFallback={authLoadingFallback}>
    <SettingsProvider>
    <SimpleOrganizationProvider>
      <MFAEnforcementGuard loadingFallback={securityLoadingFallback}>
        <WorkspaceOnboardingGuard loadingFallback={workspaceLoadingFallback}>
          <ProductOnboardingGuard loadingFallback={onboardingLoadingFallback}>
          <OptionalOfflineQueueProvider>
            <TeamProvider>
              <SelectedTeamProvider>
                <SidebarProvider mobileBreakpoint={DEVICE_NAVIGATION_ENABLED ? 768 : 1024}>
                  <BugReportProvider>
                    <div className="flex min-h-screen w-full">
                      <IdleSessionTimeoutGuard />
                      {DEVICE_NAVIGATION_ENABLED ? (
                        <Suspense fallback={<DashboardLoadingShell statusLabel="Loading navigation" message="Opening your workspace." />}>
                          <NavigationShell notices={<DashboardNotices />}>
                            <DashboardContent />
                          </NavigationShell>
                        </Suspense>
                      ) : (
                        <>
                          <GoogleReviewPrompt />
                          <DashboardChrome />
                          <Suspense fallback={null}><BottomNav /></Suspense>
                        </>
                      )}
                      <GlobalWorkOrderLauncher />
                      {OFFLINE_QUEUE_ENABLED && <OfflineEquipmentDownload />}
                    </div>
                  </BugReportProvider>
                </SidebarProvider>
              </SelectedTeamProvider>
            </TeamProvider>
          </OptionalOfflineQueueProvider>
          </ProductOnboardingGuard>
        </WorkspaceOnboardingGuard>
      </MFAEnforcementGuard>
    </SimpleOrganizationProvider>
    </SettingsProvider>
  </ProtectedRoute>
);
