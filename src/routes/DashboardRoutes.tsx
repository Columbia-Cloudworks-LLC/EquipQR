import { Link, Route } from 'react-router-dom';
import { DEVICE_NAVIGATION_ENABLED } from '@/lib/flags';
import { LegacyAuditLog } from './LegacyAuditLog';
import {
  Dashboard,
  Acquisitions,
  Rentals,
  Transport,
  Financing,
  PrivateEvidence,
  FinishedPaperwork,
  Equipment,
  BulkEquipment,
  EquipmentDetails,
  EquipmentScanner,
  WorkOrders,
  WorkOrderDetails,
  Teams,
  TeamDetails,
  FleetMap,
  Organization,
  OrganizationMembers,
  OrganizationIntegrations,
  PMTemplates,
  PMTemplateEditor,
  PMTemplateView,
  Notifications,
  Settings,
  WorkspaceOnboarding,
  GettingStartedOnboarding,
  Reports,
  InventoryList,
  BulkInventory,
  Receiving,
  InventoryItemDetail,
  PartLookup,
  AlternateGroupsPage,
  AlternateGroupDetail,
  DashboardSupport,
  AuditLog,
  DSRCockpitPage,
  DSRCasePage,
  OperatorCheckInsPage,
  QuickFormsPage,
  ProvisionYardPage,
} from '@/routes/lazyDashboardPages';
import { InventoryAccessGuard } from '@/features/inventory/components/InventoryAccessGuard';

export const dashboardRouteElements = (
  <>
    <Route path="/" element={<Dashboard />} />
    <Route path="/equipment" element={<Equipment />} />
    <Route path="/equipment/bulk" element={<BulkEquipment />} />
    <Route path="/equipment/:equipmentId" element={<EquipmentDetails />} />
    <Route path="/scan" element={<EquipmentScanner />} />
    <Route path="/acquisitions" element={<Acquisitions />} />
    <Route path="/rentals" element={<Rentals />} />
    <Route path="/transport" element={<Transport />} />
    <Route path="/financing" element={<Financing />} />
    <Route path="/private-evidence" element={<PrivateEvidence />} />
    <Route path="/finished-paperwork" element={<FinishedPaperwork />} />
    <Route path="/work-orders" element={<WorkOrders />} />
    <Route path="/work-orders/:workOrderId" element={<WorkOrderDetails />} />
    <Route path="/teams" element={<Teams />} />
    <Route path="/teams/:teamId" element={<TeamDetails />} />
    <Route path="/fleet-map" element={<FleetMap />} />
    <Route path="/organization" element={<Organization />} />
    <Route path="/organization/settings" element={<Organization />} />
    <Route path="/organization/members" element={<OrganizationMembers />} />
    <Route path="/organization/integrations" element={<OrganizationIntegrations />} />
    <Route path="/organization/audit-log" element={<AuditLog />} />
    <Route path="/pm-templates" element={<PMTemplates />} />
    <Route path="/pm-templates/new" element={<PMTemplateEditor />} />
    <Route path="/pm-templates/:templateId/edit" element={<PMTemplateEditor />} />
    <Route path="/pm-templates/:templateId" element={<PMTemplateView />} />
    <Route path="/pm-templates/:templateId/view" element={<PMTemplateView />} />
    <Route path="/notifications" element={<Notifications />} />
    <Route path="/settings" element={<Settings />} />
    <Route path="/onboarding/workspace" element={<WorkspaceOnboarding />} />
    <Route path="/onboarding/getting-started" element={<GettingStartedOnboarding />} />
    <Route path="/reports" element={<Reports />} />
    <Route path="/operator-check-ins" element={<OperatorCheckInsPage />} />
    <Route path="/quick-forms" element={<QuickFormsPage />} />
    <Route path="/operator/provision" element={<ProvisionYardPage />} />
    <Route path="/inventory" element={<InventoryAccessGuard><InventoryList /></InventoryAccessGuard>} />
    <Route path="/inventory/receiving" element={<Receiving />} />
    <Route path="/inventory/bulk" element={<InventoryAccessGuard><BulkInventory /></InventoryAccessGuard>} />
    <Route path="/inventory/:itemId" element={<InventoryAccessGuard><InventoryItemDetail /></InventoryAccessGuard>} />
    <Route path="/part-lookup" element={<InventoryAccessGuard title="Part lookup access required"><PartLookup /></InventoryAccessGuard>} />
    <Route path="/alternate-groups" element={<InventoryAccessGuard title="Alternate groups access required"><AlternateGroupsPage /></InventoryAccessGuard>} />
    <Route path="/alternate-groups/:groupId" element={<InventoryAccessGuard title="Alternate groups access required"><AlternateGroupDetail /></InventoryAccessGuard>} />
    <Route path="/support" element={<DashboardSupport />} />
    {/* Audit log moved under organization settings (#1122); keep old bookmarks working. */}
    <Route path="/audit-log" element={<LegacyAuditLog />} />
    <Route path="/dsr" element={<DSRCockpitPage />} />
    <Route path="/dsr/:requestId" element={<DSRCasePage />} />
    <Route path="*" element={
      <section className="mx-auto max-w-lg space-y-4 px-5 py-16">
        <h1 className="text-2xl font-semibold" tabIndex={-1} data-route-heading="true">Page not found</h1>
        <p className="text-muted-foreground">This link may be out of date. Check the address or use the link below to start again.</p>
        <Link className="inline-flex min-h-11 items-center font-medium underline underline-offset-4" to="/dashboard">
          {DEVICE_NAVIGATION_ENABLED ? 'Back to Home' : 'Return to dashboard'}
        </Link>
      </section>
    } />
  </>
);
