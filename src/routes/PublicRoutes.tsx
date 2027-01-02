import { QRRouteBoundary } from '@/components/qr/QRRouteBoundary';
import { Suspense } from 'react';
import { Route } from 'react-router-dom';
import SmartLanding from '@/components/landing/SmartLanding';
import {
  Auth,
  PasswordRecovery,
  ShopGuide,
  AnimationTest,
  DebugAuth,
  DebugScanFeedback,
  RepairShops,
  PMTemplatesFeature,
  InventoryManagementFeature,
  PartLookupAlternatesFeature,
  QRCodeIntegrationFeature,
  GoogleWorkspaceFeature,
  QuickBooksFeature,
  WorkOrderManagementFeature,
  TeamCollaborationFeature,
  FleetVisualizationFeature,
  CustomerCRMFeature,
  MobileFirstDesignFeature,
  Support,
  InvitationAccept,
  InventoryQRRedirect,
  EquipmentQRScan,
  WorkOrderQRRedirect,
  TermsOfService,
  PrivacyPolicy,
  PrivacyRequest,
  DoNotSellOrShare,
  Security,
  NotFound,
  Releases,
  RightToRepair,
  OperatorCheckInPublicPage,
  QuickFormPublicPage,
  ReviewEstimate,
} from '@/routes/lazyPublicPages';
import { shopPages } from '@/lib/shopPages';
import { LazyRoute } from '@/routes/LazyRoute';
import { LandingCanonicalRedirect } from '@/routes/redirects';
import { qrRouteFallback } from '@/routes/routerConfig';

export const publicRouteElements = (
  <>
    <Route path="/estimate" element={<LazyRoute><ReviewEstimate /></LazyRoute>} />
    <Route path="/" element={<SmartLanding />} />
    {shopPages.map(page => (
      <Route key={page.path} path={page.path} element={<LazyRoute><ShopGuide page={page} /></LazyRoute>} />
    ))}
    <Route path="/landing" element={<LandingCanonicalRedirect />} />
    <Route path="/auth/reset-password" element={<LazyRoute><PasswordRecovery /></LazyRoute>} />
    <Route path="/auth" element={<LazyRoute><Auth /></LazyRoute>} />
    {AnimationTest && <Route path="/debug/animation-test" element={<LazyRoute><AnimationTest /></LazyRoute>} />}
    {import.meta.env.DEV && DebugAuth && (
      <Route path="/debug-auth" element={<LazyRoute><DebugAuth /></LazyRoute>} />
    )}
    {import.meta.env.DEV && DebugScanFeedback && (
      <Route path="/debug-scan-feedback" element={<LazyRoute><DebugScanFeedback /></LazyRoute>} />
    )}
    <Route path="/solutions/repair-shops" element={<LazyRoute><RepairShops /></LazyRoute>} />
    <Route path="/features/pm-templates" element={<LazyRoute><PMTemplatesFeature /></LazyRoute>} />
    <Route path="/features/inventory" element={<LazyRoute><InventoryManagementFeature /></LazyRoute>} />
    <Route path="/features/part-lookup-alternates" element={<LazyRoute><PartLookupAlternatesFeature /></LazyRoute>} />
    <Route path="/features/qr-code-integration" element={<LazyRoute><QRCodeIntegrationFeature /></LazyRoute>} />
    <Route path="/features/google-workspace" element={<LazyRoute><GoogleWorkspaceFeature /></LazyRoute>} />
    <Route path="/features/quickbooks" element={<LazyRoute><QuickBooksFeature /></LazyRoute>} />
    <Route path="/features/work-order-management" element={<LazyRoute><WorkOrderManagementFeature /></LazyRoute>} />
    <Route path="/features/team-collaboration" element={<LazyRoute><TeamCollaborationFeature /></LazyRoute>} />
    <Route path="/features/fleet-visualization" element={<LazyRoute><FleetVisualizationFeature /></LazyRoute>} />
    <Route path="/features/customer-crm" element={<LazyRoute><CustomerCRMFeature /></LazyRoute>} />
    <Route path="/features/mobile-first-design" element={<LazyRoute><MobileFirstDesignFeature /></LazyRoute>} />
    <Route path="/support" element={<LazyRoute><Support /></LazyRoute>} />
    <Route path="/invitation/:token" element={<LazyRoute><InvitationAccept /></LazyRoute>} />
    <Route path="/qr/inventory/:itemId" element={<QRRouteBoundary><Suspense fallback={qrRouteFallback}><InventoryQRRedirect /></Suspense></QRRouteBoundary>} />
    <Route path="/qr/operator-check-in/:token" element={<QRRouteBoundary><Suspense fallback={qrRouteFallback}><OperatorCheckInPublicPage /></Suspense></QRRouteBoundary>} />
    <Route path="/qr/quick-form/:token" element={<QRRouteBoundary><Suspense fallback={qrRouteFallback}><QuickFormPublicPage /></Suspense></QRRouteBoundary>} />
    <Route path="/qr/equipment/:equipmentId" element={<QRRouteBoundary><Suspense fallback={qrRouteFallback}><EquipmentQRScan /></Suspense></QRRouteBoundary>} />
    <Route path="/qr/work-order/:workOrderId" element={<QRRouteBoundary><Suspense fallback={qrRouteFallback}><WorkOrderQRRedirect /></Suspense></QRRouteBoundary>} />
    {/* Legacy QR route: must remain after the more specific /qr/* routes so they are matched first. */}
    <Route path="/qr/:equipmentId" element={<QRRouteBoundary />} />
    <Route path="/qr/*" element={<QRRouteBoundary />} />
    <Route path="/terms-of-service" element={<LazyRoute><TermsOfService /></LazyRoute>} />
    <Route path="/privacy-policy" element={<LazyRoute><PrivacyPolicy /></LazyRoute>} />
    <Route path="/privacy-request" element={<LazyRoute><PrivacyRequest /></LazyRoute>} />
    <Route path="/do-not-sell-or-share" element={<LazyRoute><DoNotSellOrShare /></LazyRoute>} />
    <Route path="/security" element={<LazyRoute><Security /></LazyRoute>} />
    <Route path="/releases" element={<LazyRoute><Releases /></LazyRoute>} />
    <Route path="/right-to-repair" element={<LazyRoute><RightToRepair /></LazyRoute>} />
    <Route path="*" element={<LazyRoute><NotFound /></LazyRoute>} />
  </>
);
