import { FinanceLink } from '@/features/financing/FinanceLink';
import { TransportLink } from '@/features/transport/TransportLink';
import { useTransportStatus } from '@/features/transport/useTransportStatus';
import { useRentalStatus } from '@/features/rentals/useRentalStatus';
import { RentalNotice } from '@/features/rentals/RentalLink';
import { isShopAdmin } from '@/components/settings/settingsRoutes';
import { EvidenceLink } from '@/features/private-evidence/EvidenceLink';
import { LoadError } from '@/components/common/LoadError';
import { EquipmentManuals } from '@/features/equipment/manuals/EquipmentManuals';
import { ServiceFiles } from '@/features/shop-files/ServiceFiles';
import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { TabsContent } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { AlertTriangle, ArrowLeft, CopyPlus, Forklift, Plus, QrCode, Trash2 } from 'lucide-react';
import { EquipmentServiceSummaryBadge } from '@/features/equipment/components/EquipmentServiceSummaryBadge';
import type { EquipmentQRVariant } from '@/features/equipment/components/QRCodeDisplay';
import { useGoogleMapsLoader } from '@/hooks/useGoogleMapsLoader';
import { useOrganization } from '@/contexts/OrganizationContext';
import { EquipmentAutomation } from '@/features/pm-templates/automation/PMAutomation';
import { AccessRequests } from '../passport/AccessRequests';
import { ReleasePanel } from '../passport/ReleasePanel';
import { useServiceTag } from '../passport/useServiceTag';
import { useEquipmentById } from '@/features/equipment/hooks/useEquipment';
import { isOfflineEquipmentId } from '@/features/equipment/hooks/useOfflineMergedEquipment';
import { useSaveEquipmentAssignedLocation } from '@/features/equipment/hooks/useSaveEquipmentAssignedLocation';
import type { EquipmentTeamSummary } from '@/features/equipment/services/EquipmentService';
import { useIsMobile } from '@/hooks/use-mobile';
import { useUnifiedPermissions } from '@/hooks/useUnifiedPermissions';
import { usePermissions } from '@/hooks/usePermissions';
import { useInventoryAccess } from '@/features/inventory/hooks/useInventoryAccess';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import { isOrgAdminRole, isRecordOnAccessibleTeam } from '@/features/teams/utils/teamAccessScope';
import { toast } from 'sonner';
import { logger } from '@/utils/logger';
import Page from '@/components/layout/Page';
import PageHeader from '@/components/layout/PageHeader';
import EquipmentDetailsTab from '@/features/equipment/components/EquipmentDetailsTab';
import MobileEquipmentHeader from '@/features/equipment/components/MobileEquipmentHeader';
import MobileEquipmentActionBar from '@/features/equipment/components/MobileEquipmentActionBar';
import ResponsiveEquipmentTabs from '@/features/equipment/components/ResponsiveEquipmentTabs';
import { EquipmentDetailsDesktopSummary } from '@/features/equipment/components/EquipmentDetailsDesktopSummary';
import { EquipmentLocationMapPanel } from '@/components/location/EquipmentLocationMapPanel';
import { EquipmentDetailsModals } from '@/features/equipment/components/EquipmentDetailsModals';
import EquipmentForm from '@/features/equipment/components/EquipmentForm';
import { EquipmentQuickAccessDrawer } from '@/features/equipment/components/EquipmentQuickAccessDrawer';
import { useEquipmentScanLogger } from '@/features/equipment/hooks/useEquipmentScanLogger';
import { getEquipmentViewTransitionStyle } from '@/features/equipment/transitions/equipmentViewTransitionNames';
import { useEquipmentCardTransitionState } from '@/features/equipment/transitions/useEquipmentCardTransitionState';
import { useScrollMainContentToTopOnMount } from '@/features/equipment/transitions/useScrollMainContentToTopOnMount';

const EquipmentNotesTab = lazy(() => import('@/features/equipment/components/EquipmentNotesTab'));
const EquipmentWorkOrdersTab = lazy(() => import('@/features/equipment/components/EquipmentWorkOrdersTab'));
const EquipmentPartsTab = lazy(() => import('@/features/equipment/components/EquipmentPartsTab'));
const EquipmentImagesTab = lazy(() => import('@/features/equipment/components/EquipmentImagesTab'));
const EquipmentScanHistoryTab = lazy(() => import('@/features/equipment/components/EquipmentScanHistoryTab'));
const EquipmentOperatorCheckinLedgerTab = lazy(
  () => import('@/features/equipment/components/EquipmentOperatorCheckinLedgerTab'),
);

const TabContentSkeleton = () => (
  <div className="space-y-4 mt-2" role="status" aria-label="Loading tab content">
    {[0, 1, 2].map(i => (
      <div key={i} className="h-24 w-full animate-pulse rounded-lg bg-muted" />
    ))}
  </div>
);

const EQUIPMENT_TAB_VALUES = [
  'details',
  'work-orders',
  'notes',
  'parts',
  'images',
  'check-ins',
  'scan-history',
] as const;

function normalizeTabParam(tab: string | null): string {
  if (!tab) return 'details';
  if (tab === 'scans' || tab === 'history') return 'scan-history';
  return (EQUIPMENT_TAB_VALUES as readonly string[]).includes(tab) ? tab : 'details';
}

const EquipmentDetails = () => {
  const { equipmentId } = useParams<{ equipmentId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { currentOrganization, isLoading: orgLoading } = useOrganization();
  const { getUserTeamIds, isLoading: teamsLoading } = useTeamMembership();
  const isOrgAdmin = isOrgAdminRole(currentOrganization?.userRole);
  const teamsReady = isOrgAdmin || !teamsLoading;
  const { data: equipment, isLoading: equipmentLoading, error: equipmentError, refetch } = useEquipmentById(
    currentOrganization?.id || '',
    equipmentId,
    {
      userTeamIds: isOrgAdmin ? undefined : getUserTeamIds(),
      isOrgAdmin,
      enabled: teamsReady,
    },
  );
  // Admins can read released equipment. Other members need the tag lookup
  // even when the equipment row is hidden to reach its released history.
  const { data: serviceTag, isLoading: tagLoading } = useServiceTag(
    currentOrganization?.id,
    isOrgAdmin ? equipment?.id : equipmentId,
  );
  const liveUnit = equipment && !isOfflineEquipmentId(equipment.id) && !currentOrganization?.isSupportAccess ? equipment.id : undefined;
  const rental = useRentalStatus(currentOrganization?.id, liveUnit);
  const transport = useTransportStatus(currentOrganization?.id, liveUnit);
  const archived = serviceTag?.state === 'archived';
  // Equipment created offline is shown under a placeholder id. Once it syncs
  // that id is gone, so return to the list, where it now appears for real.
  const placeholderGone =
    !!equipmentId && isOfflineEquipmentId(equipmentId) && !equipment && !orgLoading && !equipmentLoading;
  useEffect(() => {
    if (placeholderGone) navigate('/dashboard/equipment', { replace: true });
  }, [placeholderGone, navigate]);

  const isMobile = useIsMobile();
  const isQRScan = searchParams.get('qr') === 'true' && searchParams.get('source') !== 'upload';
  const { canView: canViewInventory, isLoading: inventoryAccessLoading } = useInventoryAccess();
  const { activeEquipmentId } = useEquipmentCardTransitionState();
  const isTransitionActive = !!equipmentId && activeEquipmentId === equipmentId;

  useScrollMainContentToTopOnMount(equipmentId);

  const [activeTab, setActiveTab] = useState(() => normalizeTabParam(searchParams.get('tab')));
  const [isWorkOrderFormOpen, setIsWorkOrderFormOpen] = useState(false);
  const [noteRequest, setNoteRequest] = useState(0);
  const openNote = () => {
    setActiveTab('notes');
    setNoteRequest(value => value + 1);
  };
  const [isQRCodeOpen, setIsQRCodeOpen] = useState(false);
  const [qrInitialVariant, setQrInitialVariant] = useState<EquipmentQRVariant>('equipment');
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isWorkingHoursModalOpen, setIsWorkingHoursModalOpen] = useState(false);
  const [isEditingSummaryLocation, setIsEditingSummaryLocation] = useState(false);
  const [isCloneFormOpen, setIsCloneFormOpen] = useState(false);

  const tabParam = searchParams.get('tab');
  useEffect(() => {
    if (tabParam) {
      setActiveTab(normalizeTabParam(tabParam));
    }
  }, [tabParam]);

  // Users without inventory access must see no evidence of parts — bounce
  // direct ?tab=parts navigation back to the details tab once access resolves.
  useEffect(() => {
    if (inventoryAccessLoading) {
      return;
    }

    if (!canViewInventory && (activeTab === 'parts' || tabParam === 'parts')) {
      setActiveTab('details');
      if (tabParam === 'parts') {
        const nextSearchParams = new URLSearchParams(searchParams);
        nextSearchParams.delete('tab');
        setSearchParams(nextSearchParams, { replace: true });
      }
    }
  }, [
    inventoryAccessLoading,
    canViewInventory,
    activeTab,
    tabParam,
    searchParams,
    setSearchParams,
  ]);

  const permissions = useUnifiedPermissions();
  const canCreateOrder = !!equipment && !archived && permissions.workOrders.canCreateForTeam(equipment.team_id);
  const startOrder = canCreateOrder ? () => setIsWorkOrderFormOpen(true) : undefined;

  useEffect(() => {
    if (!equipment || tagLoading || archived) return;

    if (searchParams.get('showQR') === 'true') {
      setIsQRCodeOpen(!isOfflineEquipmentId(equipment.id));
      const next = new URLSearchParams(searchParams);
      next.delete('showQR');
      setSearchParams(next, { replace: true });
      return;
    }
    const createParam = searchParams.get('createWorkOrder');
    if (!createParam) return;

    if (canCreateOrder) setIsWorkOrderFormOpen(true);

    const nextSearchParams = new URLSearchParams(searchParams);
    nextSearchParams.delete('createWorkOrder');
    setSearchParams(nextSearchParams, { replace: true });
  }, [equipment, searchParams, setSearchParams, tagLoading, archived, canCreateOrder]);

  useEquipmentScanLogger({
    equipmentId,
    organizationId: currentOrganization?.id,
    scanLocationCollectionEnabled: currentOrganization?.scanLocationCollectionEnabled,
    isQRScan,
    equipment,
  });

  const assignedTeam = (equipment?.team ?? null) as EquipmentTeamSummary | null;
  const canEditLocation = equipment && !archived
    ? permissions.equipment.getPermissions(equipment.team_id || undefined).canEdit
    : false;
  const { saveAssignedLocation, isSavingLocation: isSavingSummaryLocation } =
    useSaveEquipmentAssignedLocation(currentOrganization?.id, equipmentId, equipment?.updated_at);
  const { isLoaded: isPlacesLoadedForSummary } = useGoogleMapsLoader({
    enabled: isEditingSummaryLocation,
  });
  const { canCreateEquipment, canCreateEquipmentForTeam } = usePermissions();
  const canCreateEquipmentHere = equipment?.team_id
    ? canCreateEquipmentForTeam(equipment.team_id)
    : canCreateEquipment();
  const handleOpenCloneForm = canCreateEquipmentHere ? () => setIsCloneFormOpen(true) : undefined;
  const isLoading = orgLoading || equipmentLoading || tagLoading || (!isOrgAdmin && teamsLoading);
  const isAdmin =
    currentOrganization?.userRole === 'owner' || currentOrganization?.userRole === 'admin';

  const handleOpenQrCode = (initialVariant: EquipmentQRVariant = 'equipment') => {
    if (!equipment || isOfflineEquipmentId(equipment.id)) return;
    setQrInitialVariant(initialVariant);
    setIsQRCodeOpen(true);
  };

  const handleCloseQrCode = () => {
    setIsQRCodeOpen(false);
    setQrInitialVariant('equipment');
  };

  if (!currentOrganization) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <PageHeader
          title="Equipment Details"
          description="Please select an organization to view equipment details."
        />
        <Card>
          <CardContent className="text-center py-12">
            <Forklift className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">No Organization Selected</h3>
            <p className="text-muted-foreground">
              Please select an organization to view equipment details.
            </p>
          </CardContent>
        </Card>
      </Page>
    );
  }

  if (isLoading) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <div
          className="space-y-6"
          style={getEquipmentViewTransitionStyle('shell', isTransitionActive)}
        >
          <PageHeader title="Equipment Details" description="Loading equipment information..." />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-1">
              <Skeleton className="h-64 w-full rounded-lg" />
            </div>
            <div className="lg:col-span-2 space-y-4">
              <Skeleton className="h-32 w-full rounded-lg" />
              <Skeleton className="h-32 w-full rounded-lg" />
            </div>
          </div>
        </div>
      </Page>
    );
  }

  if (!equipment && equipmentError && equipmentError.message !== 'Equipment not found') {
    return (
      <Page maxWidth="2xl" className="space-y-4">
        <PageHeader title="Equipment Details" backLink={{ label: 'Back to Equipment', href: '/dashboard/equipment' }} />
        <LoadError label="this equipment" retry={refetch} />
      </Page>
    );
  }

  if (archived && !isAdmin) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <Card>
          <CardContent className="space-y-4 p-6">
            <h1 className="text-xl font-semibold">No longer tracked by {currentOrganization.name}</h1>
            <p>This shop has stopped tracking this machine. Use the last four serial characters to view its released history.</p>
            <Button asChild><a href={`/qr/equipment/${equipmentId}?history=1`}>View service passport</a></Button>
          </CardContent>
        </Card>
      </Page>
    );
  }

  if (
    !equipment ||
    !isRecordOnAccessibleTeam(isOrgAdmin, getUserTeamIds(), equipment.team_id)
  ) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <PageHeader title="Equipment Details" description="Equipment not found" />
        <Card>
          <CardContent className="text-center py-12">
            <Forklift className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">Equipment not found</h3>
            <p className="text-muted-foreground">
              The equipment you're looking for doesn't exist or you don't have access to it.
            </p>
            <Button
              variant="outline"
              onClick={() => navigate('/dashboard/equipment')}
              className="mt-4"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Equipment
            </Button>
          </CardContent>
        </Card>
      </Page>
    );
  }

  return (
    <Page maxWidth="7xl" padding="responsive">
      <div
        className="space-y-3 md:space-y-6"
        style={getEquipmentViewTransitionStyle('shell', isTransitionActive)}
      >
        {isOfflineEquipmentId(equipment.id) && (
          <p role="status" className="rounded-md bg-muted p-3 text-sm">
            This machine is waiting to sync. You can print its QR label after it syncs.
          </p>
        )}
        {isAdmin && !currentOrganization.isSupportAccess && !archived && !isOfflineEquipmentId(equipment.id) && (
          <AccessRequests key={equipment.id} org={currentOrganization.id} equipment={equipment.id} />
        )}
        {serviceTag && (archived || serviceTag.due) && (
          <ReleasePanel key={equipment.id} machine={equipment} shop={currentOrganization.name} admin={isAdmin} status={serviceTag} />
        )}
        {isMobile ? (
          <>
            <MobileEquipmentHeader
              equipment={equipment}
              onShowQRCode={isOfflineEquipmentId(equipment.id) ? undefined : () => handleOpenQrCode()}
              onShowWorkingHours={archived ? undefined : () => setIsWorkingHoursModalOpen(true)}
              onAddAnotherLikeThis={handleOpenCloneForm}
            />
            <EquipmentServiceSummaryBadge
              equipmentId={equipment.id}
              organizationId={currentOrganization.id}
            />
            {!archived && (
              <MobileEquipmentActionBar
                equipmentId={equipment.id}
                onCreateWorkOrder={startOrder}
                onAddNote={openNote}
                moreActions={
                  <EquipmentQuickAccessDrawer
                    equipmentId={equipment.id}
                    equipmentName={equipment.name}
                    organizationId={currentOrganization.id}
                    onShowQrCode={(variant) => handleOpenQrCode(variant)}
                    onCreateWorkOrder={startOrder}
                    onAddNote={openNote}
                    onAddAnotherLikeThis={handleOpenCloneForm}
                  />
                }
              />
            )}
            <details className="rounded-lg border bg-card">
              <summary className="cursor-pointer px-3 py-3 text-sm font-medium">
                Location &amp; map
              </summary>
              <Card>
                <EquipmentLocationMapPanel
                  layout="card"
                  equipment={equipment}
                  assignedTeam={assignedTeam}
                  organizationId={currentOrganization.id}
                  scanLocationCollectionEnabled={currentOrganization.scanLocationCollectionEnabled}
                  canEditLocation={canEditLocation}
                  isEditingAddress={isEditingSummaryLocation}
                  isSavingAddress={isSavingSummaryLocation}
                  isPlacesLoaded={isPlacesLoadedForSummary}
                  onStartAddressEdit={() => setIsEditingSummaryLocation(true)}
                  onCancelAddressEdit={() => setIsEditingSummaryLocation(false)}
                  onSaveAddress={async (data) => {
                    try {
                      await saveAssignedLocation(data);
                      setIsEditingSummaryLocation(false);
                    } catch (error) {
                      logger.error('Error updating equipment location from map card', error);
                      toast.error('Failed to update equipment location');
                    }
                  }}
                  mapHeight="180px"
                />
              </Card>
            </details>
          </>
        ) : (
          <>
            <PageHeader
              density="compact"
              title={equipment.name}
              description={`${equipment.manufacturer} ${equipment.model} • ${equipment.serial_number}`}
              titleStyle={getEquipmentViewTransitionStyle('name', isTransitionActive)}
              descriptionStyle={getEquipmentViewTransitionStyle('meta', isTransitionActive)}
              breadcrumbs={[
                { label: 'Equipment', href: '/dashboard/equipment' },
                { label: equipment.name },
              ]}
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <EquipmentServiceSummaryBadge
                    equipmentId={equipment.id}
                    organizationId={currentOrganization.id}
                  />
                  {startOrder && <Button variant="default" onClick={startOrder}>
                    <Plus className="h-4 w-4 mr-2" />
                    Work Order
                  </Button>}
                  {handleOpenCloneForm && (
                    <Button variant="outline" onClick={handleOpenCloneForm}>
                      <CopyPlus className="h-4 w-4 mr-2" />
                      Add Another Like This
                    </Button>
                  )}
                  <Button variant="outline" disabled={isOfflineEquipmentId(equipment.id)} onClick={() => handleOpenQrCode()}>
                    <QrCode className="h-4 w-4 mr-2" />
                    QR Code
                  </Button>
                </div>
              }
            />
            <EquipmentDetailsDesktopSummary
              equipment={equipment}
              assignedTeam={assignedTeam}
              organizationId={currentOrganization.id}
              scanLocationCollectionEnabled={currentOrganization.scanLocationCollectionEnabled}
              canEditLocation={canEditLocation}
              isEditingLocation={isEditingSummaryLocation}
              isSavingLocation={isSavingSummaryLocation}
              isPlacesLoaded={isPlacesLoadedForSummary}
              mediaStyle={getEquipmentViewTransitionStyle('image', isTransitionActive)}
              onStartLocationEdit={() => setIsEditingSummaryLocation(true)}
              onCancelLocationEdit={() => setIsEditingSummaryLocation(false)}
              onSaveLocation={async (data) => {
                try {
                  await saveAssignedLocation(data);
                  setIsEditingSummaryLocation(false);
                } catch (error) {
                  logger.error('Error updating equipment location from map card', error);
                  toast.error('Failed to update equipment location');
                }
              }}
            />
          </>
        )}

        {liveUnit && isShopAdmin(currentOrganization) && (equipment.ownership_type === 'shop' || serviceTag?.trade) &&
          <FinanceLink equipment={liveUnit} />}
        <RentalNotice data={rental} equipment={equipment.id} />
        {liveUnit && (transport || equipment.ownership_type === 'shop' || serviceTag?.trade) &&
          <TransportLink scope="equipment" id={liveUnit} office={isShopAdmin(currentOrganization)} stage={transport} />}
        <ResponsiveEquipmentTabs
          activeTab={activeTab}
          onTabChange={tab => {
              setActiveTab(tab);
              setNoteRequest(0);
            }}
          showPartsTab={canViewInventory}
        >
          <TabsContent value="details">
            <EquipmentDetailsTab
              trade={serviceTag?.trade}
              custodyLocked={!!rental?.stage || !!transport}
              equipment={equipment}
              assignedTeam={assignedTeam}
            />
            {!isOfflineEquipmentId(equipment.id) && (
              <EvidenceLink org={currentOrganization.id} context={{ subject: 'equipment', subjectId: equipment.id }} />
            )}
            {!isOfflineEquipmentId(equipment.id) && (
              <EquipmentManuals key={'manuals-' + equipment.id} org={currentOrganization.id}
                equipment={equipment.id} manage={isAdmin && !archived} />
            )}
            {isAdmin && !isOfflineEquipmentId(equipment.id) && (
              <ServiceFiles
                key={'file-' + equipment.id}
                org={currentOrganization.id}
                equipment={equipment.id}
                prior={archived ? serviceTag?.chapters.slice(0, -1) : serviceTag?.chapters}
              />
            )}
            {isShopAdmin(currentOrganization) && !isOfflineEquipmentId(equipment.id) &&
              (equipment.ownership_type === 'shop' || serviceTag?.trade) && (
              <Link to={'/dashboard/acquisitions?equipment=' + equipment.id}
                className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-4 text-sm font-medium hover:bg-muted/50">
                <span>Acquisition &amp; resale</span>
                <span className="text-primary">{serviceTag?.trade && serviceTag.trade !== 'inventory' ? 'Open private record' : 'Review purchase and costs'} →</span>
              </Link>
            )}
            {isAdmin && !isOfflineEquipmentId(equipment.id) && !archived && (
              <EquipmentAutomation key={equipment.id} org={currentOrganization.id} id={equipment.id} />
            )}
            {serviceTag?.state === 'active' && (
              <div className="mt-4">
                <ReleasePanel key={equipment.id} machine={equipment} shop={currentOrganization.name} admin={isAdmin} status={serviceTag} />
              </div>
            )}
          </TabsContent>

          <TabsContent value="notes">
            {activeTab === 'notes' && (
              <Suspense fallback={<TabContentSkeleton />}>
                <EquipmentNotesTab
                  key={equipment.id}
                  noteRequest={noteRequest}
                  equipmentId={equipment.id}
                  organizationId={currentOrganization.id}
                  equipmentTeamId={equipment.team_id || undefined}
                  currentDisplayImage={equipment.image_url}
                />
              </Suspense>
            )}
          </TabsContent>

          <TabsContent value="work-orders">
            {activeTab === 'work-orders' && (
              <Suspense fallback={<TabContentSkeleton />}>
                <EquipmentWorkOrdersTab
                  archived={archived}
                  equipmentId={equipment.id}
                  organizationId={currentOrganization.id}
                  onCreateWorkOrder={startOrder}
                  equipmentManufacturer={equipment.manufacturer}
                  equipmentModel={equipment.model}
                  equipmentSerialNumber={equipment.serial_number}
                  equipment={equipment}
                  assignedTeamName={assignedTeam?.name ?? null}
                />
              </Suspense>
            )}
          </TabsContent>

          {canViewInventory && (
            <TabsContent value="parts">
              {activeTab === 'parts' && (
                <Suspense fallback={<TabContentSkeleton />}>
                  <EquipmentPartsTab
                    equipmentId={equipment.id}
                    organizationId={currentOrganization.id}
                  />
                </Suspense>
              )}
            </TabsContent>
          )}

          <TabsContent value="images">
            {activeTab === 'images' && (
              <Suspense fallback={<TabContentSkeleton />}>
                <EquipmentImagesTab
                  key={equipment.id}
                  equipmentId={equipment.id}
                  organizationId={currentOrganization.id}
                  equipmentTeamId={equipment.team_id || undefined}
                  currentDisplayImage={equipment.image_url || undefined}
                  equipmentName={equipment.name}
                />
              </Suspense>
            )}
          </TabsContent>

          <TabsContent value="check-ins">
            {activeTab === 'check-ins' && (
              <Suspense fallback={<TabContentSkeleton />}>
                <EquipmentOperatorCheckinLedgerTab
                  organizationId={currentOrganization.id}
                  equipmentId={equipment.id}
                  equipmentName={equipment.name}
                  isAdmin={isAdmin}
                  onOpenQrCodeForAssignment={(assignmentId) =>
                    handleOpenQrCode(`assignment:${assignmentId}`)
                  }
                />
              </Suspense>
            )}
          </TabsContent>

          <TabsContent value="scan-history">
            {activeTab === 'scan-history' && (
              <Suspense fallback={<TabContentSkeleton />}>
                <EquipmentScanHistoryTab
                  equipmentId={equipment.id}
                  organizationId={currentOrganization.id}
                  scanLocationCollectionEnabled={currentOrganization.scanLocationCollectionEnabled}
                />
              </Suspense>
            )}
          </TabsContent>
        </ResponsiveEquipmentTabs>

        {isAdmin && !archived && !serviceTag?.claimed && !serviceTag?.due && (
          <div className="mt-8 space-y-4">
            <Card className="border-destructive/80 bg-destructive/[0.06] dark:bg-destructive/10">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg font-semibold tracking-tight text-destructive">
                  <AlertTriangle className="h-4 w-4" />
                  Delete Equipment
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Deleting equipment permanently removes it and cannot be undone.
                </p>
                <Button
                  variant="destructive"
                  onClick={() => setIsDeleteDialogOpen(true)}
                  className="w-full sm:w-auto"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete Equipment
                </Button>
              </CardContent>
            </Card>
          </div>
        )}

        <EquipmentDetailsModals
          equipmentId={equipmentId}
          serialNumber={equipment.serial_number}
          equipmentName={equipment.name}
          organizationId={currentOrganization.id}
          isAdmin={isAdmin}
          isWorkOrderFormOpen={isWorkOrderFormOpen}
          isQRCodeOpen={isQRCodeOpen && !isOfflineEquipmentId(equipment.id)}
          qrInitialVariant={qrInitialVariant}
          isDeleteDialogOpen={isDeleteDialogOpen}
          isWorkingHoursModalOpen={isWorkingHoursModalOpen}
          onCloseWorkOrderForm={() => {
            setIsWorkOrderFormOpen(false);
          }}
          onCloseQRCode={handleCloseQrCode}
          onDeleteDialogOpenChange={setIsDeleteDialogOpen}
          onDeleteSuccess={() => navigate('/dashboard/equipment')}
          onCloseWorkingHours={() => setIsWorkingHoursModalOpen(false)}
        />

        {isCloneFormOpen && (
          <EquipmentForm
            open
            onClose={() => setIsCloneFormOpen(false)}
            cloneSource={equipment}
            onCreated={(newEquipmentId) => {
              setActiveTab('details');
              navigate(`/dashboard/equipment/${newEquipmentId}`);
            }}
          />
        )}
      </div>
    </Page>
  );
};

export default EquipmentDetails;
