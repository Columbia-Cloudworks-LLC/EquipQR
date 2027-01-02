import { PaymentFollowUp } from '../components/PaymentFollowUp';
import { OfficeReview } from '../components/OfficeReview';
import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';
import RequestUpdates from '../components/RequestUpdates';
import { isOfflineId } from '../types/offlineMergedWorkOrder';
import { EvidenceLink } from '@/features/private-evidence/EvidenceLink';
import { LoadError } from '@/components/common/LoadError';
import Page from '@/components/layout/Page';
import PageHeader from '@/components/layout/PageHeader';
import { ServiceFiles } from '@/features/shop-files/ServiceFiles';
import React, { useState, useRef, useMemo } from 'react';
import { useParams, useSearchParams, Navigate } from 'react-router-dom';
import { useIsMobile } from '@/hooks/use-mobile';
import { useWorkOrderDetailsData } from '@/features/work-orders/components/hooks/useWorkOrderDetailsData';
import { useWorkOrderDetailsActions } from '@/features/work-orders/hooks/useWorkOrderDetailsActions';
import { logNavigationEvent } from '@/utils/navigationDebug';
import { WorkOrderDetailsMobileHeader } from '@/features/work-orders/components/WorkOrderDetailsMobileHeader';
import { WorkOrderDetailsDesktopHeader } from '@/features/work-orders/components/WorkOrderDetailsDesktopHeader';
import { WorkOrderDetailsSidebar } from '@/features/work-orders/components/WorkOrderDetailsSidebar';
import EquipmentQROpenWorkOrders from '@/features/equipment/components/qr/EquipmentQROpenWorkOrders';
import { LaborTimer } from '../components/LaborTimer';
import { useWorkTimer } from '@/features/work-orders/hooks/useWorkTimer';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useInitializePMChecklist } from '@/features/pm-templates/hooks/useInitializePMChecklist';
import { Button } from '@/components/ui/button';
import { formatStatus, isOverdue } from '../utils/workOrderHelpers';
import { resolveWorkOrderAssignment } from '../utils/resolveWorkOrderAssignment';
import { getPMActionLabel, getPMChecklistStats } from '@/features/work-orders/utils/pmChecklistStats';
import { useWorkOrderDetailsExports } from '@/features/work-orders/hooks/useWorkOrderDetailsExports';
import { useWorkOrderDetailsActionQuery } from '@/features/work-orders/hooks/useWorkOrderDetailsActionQuery';
import { useWorkOrderDetailsStagger } from '@/features/work-orders/hooks/useWorkOrderDetailsStagger';
import { useWorkOrderDetailsPMInitialization } from '@/features/work-orders/hooks/useWorkOrderDetailsPMInitialization';
import { useWorkOrderDetailsMobileWorkflow } from '@/features/work-orders/hooks/useWorkOrderDetailsMobileWorkflow';
import { useWorkOrderDetailsNotesComposer } from '@/features/work-orders/hooks/useWorkOrderDetailsNotesComposer';
import { useWorkOrderInlineFieldSave } from '@/features/work-orders/hooks/useWorkOrderInlineFieldSave';
import { useSaveEquipmentAssignedLocation } from '@/features/equipment/hooks/useSaveEquipmentAssignedLocation';
import { useGoogleMapsLoader } from '@/hooks/useGoogleMapsLoader';
import { useUnifiedPermissions } from '@/hooks/useUnifiedPermissions';
import type { EquipmentLocationEditProps } from '@/components/location/equipmentLocationEditProps';
import { mapToWorkOrderData } from '@/features/work-orders/utils/workOrderCardMappers';
import { toast } from 'sonner';
import { logger } from '@/utils/logger';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineQueue } from '@/contexts/OfflineQueueContext';
import {
  buildMobileWorkOrderAssigneeSummary,
  buildOfflineSyncState,
  buildWorkOrderAssigneeSummary,
  buildWorkOrderTeamSummary,
  getMobileWorkOrderDetailsBottomPaddingClass,
  isFooterRoleEligible,
  shouldHideInlineNoteAddButton,
  shouldShowMobileActionFooter,
  shouldShowMobileSyncBanner,
} from '@/features/work-orders/utils/workOrderDetailsViewModel';
import { WorkOrderDetailsMobileContent } from '@/features/work-orders/components/WorkOrderDetailsMobileContent';
import { WorkOrderDetailsDesktopContent } from '@/features/work-orders/components/WorkOrderDetailsDesktopContent';
import { WorkOrderDetailsOverlays } from '@/features/work-orders/components/WorkOrderDetailsOverlays';
import WorkOrderQRCodeDisplay from '@/features/work-orders/components/WorkOrderQRCodeDisplay';
import { PMChangeWarningDialog } from '@/features/work-orders/components/PMChangeWarningDialog';
import { WorkOrderPMManagementDialog } from '@/features/work-orders/components/WorkOrderPMManagementDialog';
import {
  getWorkOrderDescriptionLockMessage,
  getWorkOrderNotesLockMessage,
} from '@/features/work-orders/utils/workOrderLockCopy';

const WorkOrderDetails = () => {
  const { workOrderId } = useParams<{ workOrderId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const isMobile = useIsMobile();

  const actionParam = searchParams.get('action');
  const shouldAutoOpenNoteForm = actionParam === 'add-note';
  const shouldAutoOpenPDFDialog = actionParam === 'download-pdf';
  const shouldAutoDownloadWorksheet = actionParam === 'download-worksheet';
  const shouldAutoFocusPM = actionParam === 'pm';
  const notesSectionRef = useRef<HTMLDivElement>(null);
  const pmSectionRef = useRef<HTMLDivElement>(null);
  const costsSectionRef = useRef<HTMLDivElement>(null);

  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string>('');
  const [isEditingWorkOrderEquipmentLocation, setIsEditingWorkOrderEquipmentLocation] = useState(false);
  const [showPMManagementDialog, setShowPMManagementDialog] = useState(false);
  const [showWorkOrderQr, setShowWorkOrderQr] = useState(false);

  const { user } = useAuth();
  const permissions = useUnifiedPermissions();

  const {
    workOrder,
    equipment,
    pmData,
    workOrderLoading,
    retryWorkOrder,
    pmLoading,
    retryPM,
    pmError,
    permissionLevels,
    formMode,
    isWorkOrderLocked,
    canAddCosts,
    canEditCosts,
    canViewWorkOrderCosts,
    canAddNotes,
    canUsePrivateNotes,
    canUpload,
    canEdit,
    baseCanAddNotes,
    currentOrganization
  } = useWorkOrderDetailsData(workOrderId || '', selectedEquipmentId);

  const initializePMChecklist = useInitializePMChecklist();
  const { stagger } = useWorkOrderDetailsStagger();

  const documentTitle = workOrder
    ? `${workOrder.title}${equipment ? ` – ${equipment.name}` : ''}`
    : undefined;
  useDocumentTitle(documentTitle);

  React.useEffect(() => {
    if (workOrder?.equipment_id) {
      setSelectedEquipmentId(workOrder.equipment_id);
    }
  }, [workOrder?.id, workOrder?.equipment_id]);

  const hasWorkOrder = !!workOrder;
  const teamName = workOrder?.teamName;
  const assigneeName = workOrder?.assigneeName;
  const teamData = useMemo(
    () => hasWorkOrder ? { name: teamName } : undefined,
    [hasWorkOrder, teamName]
  );
  const assigneeData = useMemo(
    () => hasWorkOrder ? { name: assigneeName } : undefined,
    [hasWorkOrder, assigneeName]
  );

  useWorkOrderDetailsPMInitialization({
    workOrderId: workOrder?.id,
    workOrderEquipmentId: workOrder?.equipment_id,
    hasPm: workOrder?.has_pm,
    pmData,
    pmLoading,
    pmError,
    workOrderLoading,
    selectedEquipmentId,
    organizationId: currentOrganization?.id,
    isManager: permissionLevels.isManager,
    isTechnician: permissionLevels.isTechnician,
    defaultPmTemplateId: equipment?.default_pm_template_id,
    initializePMChecklist,
  });

  const canEditInlineFields = canEdit && !isWorkOrderLocked &&
    ![workOrder?.description, workOrder?.title].some(text => text?.includes('[price hidden]'));
  const canEditAssignment = permissionLevels.canAssign && !isWorkOrderLocked;
  const canEditEquipmentLocation =
    canEditInlineFields &&
    equipment != null &&
    permissions.equipment.getPermissions(equipment.team_id || undefined).canEdit;

  const { saveAssignedLocation, isSavingLocation: isSavingWorkOrderEquipmentLocation } =
    useSaveEquipmentAssignedLocation(currentOrganization?.id, equipment?.id, equipment?.updated_at);
  const { isLoaded: isPlacesLoadedForWorkOrderLocation } = useGoogleMapsLoader({
    enabled: isEditingWorkOrderEquipmentLocation,
  });

  const equipmentLocationEdit = useMemo((): EquipmentLocationEditProps | undefined => {
    if (!canEditEquipmentLocation) {
      return undefined;
    }

    return {
      canEditLocation: true,
      isEditingAddress: isEditingWorkOrderEquipmentLocation,
      isSavingAddress: isSavingWorkOrderEquipmentLocation,
      isPlacesLoaded: isPlacesLoadedForWorkOrderLocation,
      onStartAddressEdit: () => setIsEditingWorkOrderEquipmentLocation(true),
      onCancelAddressEdit: () => setIsEditingWorkOrderEquipmentLocation(false),
      onSaveAddress: async (data) => {
        try {
          await saveAssignedLocation(data);
          setIsEditingWorkOrderEquipmentLocation(false);
        } catch (error) {
          logger.error('Error updating equipment location from work order', error);
          toast.error('Failed to update equipment location');
        }
      },
    };
  }, [
    canEditEquipmentLocation,
    isEditingWorkOrderEquipmentLocation,
    isPlacesLoadedForWorkOrderLocation,
    isSavingWorkOrderEquipmentLocation,
    saveAssignedLocation,
  ]);

  const {
    showMobileSidebar,
    setShowMobileSidebar,
    handleStatusUpdate,
    handlePMUpdate,
    handleUpdateWorkOrder,
    showPMWarning,
    setShowPMWarning,
    pmChangeType,
    handleConfirmPMChange,
    handleCancelPMChange,
    getPMDataDetails,
    isUpdating: isUpdatingWorkOrder,
  } = useWorkOrderDetailsActions(workOrderId || '', currentOrganization?.id || '', pmData, workOrder?.updated_at);

  const pmWarningDetails = useMemo(() => getPMDataDetails(), [getPMDataDetails]);

  const workOrderDetailedPermissions = workOrder
    ? permissions.workOrders.getDetailedPermissions({
        ...mapToWorkOrderData(workOrder),
        organizationId: currentOrganization?.id ?? '',
        teamId: equipment?.team_id ?? workOrder.equipmentTeamId ?? undefined,
      })
    : null;
  const canManagePM = Boolean(workOrderDetailedPermissions?.canEditPM && !isWorkOrderLocked);
  const pmManagementPendingConfirmRef = React.useRef(false);

  const handleSavePMManagement = React.useCallback(
    async (data: Parameters<typeof handleUpdateWorkOrder>[0]) => {
      if (!canManagePM) {
        toast.error('You do not have permission to manage PM checklists on this work order.');
        return;
      }
      const equipmentIdForPm = selectedEquipmentId || workOrder?.equipment_id || '';
      try {
        const outcome = await handleUpdateWorkOrder(data, workOrder?.has_pm, equipmentIdForPm);
        if (outcome === 'completed') {
          setShowPMManagementDialog(false);
        } else {
          pmManagementPendingConfirmRef.current = true;
        }
      } catch {
        // The action reports the error. Keep the selected template available to retry.
        pmManagementPendingConfirmRef.current = false;
      }
    },
    [canManagePM, handleUpdateWorkOrder, selectedEquipmentId, workOrder?.equipment_id, workOrder?.has_pm],
  );

  const handleConfirmPMChangeFromDetails = React.useCallback(async () => {
    const saved = await handleConfirmPMChange();
    if (saved && pmManagementPendingConfirmRef.current) setShowPMManagementDialog(false);
    pmManagementPendingConfirmRef.current = false;
  }, [handleConfirmPMChange]);

  const handleCancelPMChangeFromDetails = React.useCallback(() => {
    pmManagementPendingConfirmRef.current = false;
    handleCancelPMChange();
  }, [handleCancelPMChange]);

  const canCaptureCosts =
    (canAddCosts || canEditCosts) && !isWorkOrderLocked;

  const workTimer = useWorkTimer(workOrderId, currentOrganization?.id, user?.id, canCaptureCosts);
  const offlineQueue = useOfflineQueue();

  const {
    showMobileActionSheet,
    setShowMobileActionSheet,
    showMobileCompleteDialog,
    setShowMobileCompleteDialog,
    showFieldAcceptDialog,
    setShowFieldAcceptDialog,
    showMobilePDFDialog,
    setShowMobilePDFDialog,
    mobilePdfDialogFocusDrive,
    openMobilePdfDialog,
    mobileReviewOpen,
    setMobileReviewOpen,
    mobileStatusMutation,
    fieldAcceptanceMutation,
    startMobileWorkOrder,
    putAssignedMobileWorkOrderOnHold,
    pauseResumeMobileWorkOrder,
    handleFieldAcceptComplete,
    completeMobileWorkOrder,
  } = useWorkOrderDetailsMobileWorkflow({
    workOrder,
    organizationId: currentOrganization?.id,
    workTimer,
  });

  const { openNoteFormTrigger, openCaptureTrigger, openNotesComposer, openPhotoCapture } =
    useWorkOrderDetailsNotesComposer({
      notesSectionRef,
      isOnline: offlineQueue.isOnline,
    });

  const { saveField } = useWorkOrderInlineFieldSave(workOrderId || '', workOrder?.updated_at);
  const handleSaveDescription = React.useCallback(
    async (description: string) => {
      await saveField('description', description);
    },
    [saveField],
  );

  const exports = useWorkOrderDetailsExports({
    workOrder,
    equipment,
    pmData,
    organizationId: currentOrganization?.id,
    organizationName: currentOrganization?.name,
    isManager: permissionLevels.isManager,
  });

  useWorkOrderDetailsActionQuery({
    actionParam,
    shouldAutoOpenNoteForm,
    shouldAutoOpenPDFDialog,
    shouldAutoDownloadWorksheet,
    shouldAutoFocusPM,
    workOrderLoading,
    hasWorkOrder: Boolean(workOrder),
    setSearchParams,
    notesSectionRef,
    pmSectionRef,
    onAutoOpenPDFDialog: () => openMobilePdfDialog(false),
    onAutoDownloadWorksheet: () => {
      if (!isWorkOrderLocked) void exports.handleMobileDownloadWorksheet();
    },
  });

  if (!workOrderId) {
    logNavigationEvent('REDIRECT_NO_WORK_ORDER_ID');
    return <Navigate to="/dashboard/work-orders" replace />;
  }

  if (workOrderLoading || !currentOrganization) {
    logNavigationEvent('LOADING_STATE', { workOrderLoading, hasOrganization: !!currentOrganization });
    return (
      <div className="space-y-6 p-4" role="status" aria-label="Loading work order details">
        <span className="sr-only">Loading work order details...</span>
        <div className="h-8 bg-muted animate-pulse rounded" aria-hidden="true" />
        <div className="h-64 bg-muted animate-pulse rounded" aria-hidden="true" />
      </div>
    );
  }

  if (!workOrder) {
    return (
      <Page maxWidth="2xl" className="space-y-4">
        <PageHeader
          title={retryWorkOrder ? 'Work order details' : 'Work order unavailable'}
          backLink={{ label: 'Back to work orders', href: '/dashboard/work-orders' }}
          description={retryWorkOrder ? undefined : 'Check the link and your selected organization, or ask your team about access.'}
        />
        {retryWorkOrder && <LoadError label="this work order" retry={retryWorkOrder} />}
      </Page>
    );
  }

  logNavigationEvent('SUCCESSFUL_RENDER', {
    workOrderId,
    formMode,
    hasPermissions: !!permissionLevels,
    organizationId: currentOrganization.id
  });

  const footerRoleEligible = isFooterRoleEligible({
    permissionLevels,
    assigneeId: workOrder.assignee_id,
    createdBy: workOrder.created_by,
    status: workOrder.status,
    userId: user?.id,
  });

  const showMobileActionFooter = shouldShowMobileActionFooter({
    isMobile,
    isWorkOrderLocked,
    workOrderStatus: workOrder.status,
    footerRoleEligible,
  });
  const hideInlineNoteAddButton = shouldHideInlineNoteAddButton(showMobileActionFooter);

  const canCompletePmGate = !workOrder.has_pm || pmData?.status === 'completed';
  const pmChecklist = getPMChecklistStats(pmData?.checklist_data);
  const syncState = buildOfflineSyncState(offlineQueue);
  const showMobileSyncBanner = showMobileActionFooter && shouldShowMobileSyncBanner(syncState);
  const teamSummary = buildWorkOrderTeamSummary(workOrder, equipment);
  const assigneeNameSummary = buildWorkOrderAssigneeSummary(workOrder.assigneeName);
  const mobileAssigneeSummary = buildMobileWorkOrderAssigneeSummary(workOrder.assigneeName);
  const noteComposerLockMessage =
    isWorkOrderLocked && baseCanAddNotes
      ? getWorkOrderNotesLockMessage(workOrder.status)
      : undefined;
  const descriptionLockMessage =
    isWorkOrderLocked && canEdit
      ? getWorkOrderDescriptionLockMessage(workOrder.status)
      : undefined;

  const scrollToPMSection = () => {
    pmSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const scrollToCostsSection = () => {
    costsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const officeReview = user && currentOrganization.id === workOrder.organization_id &&
    isOrgAdminRole(currentOrganization.userRole) && currentOrganization.userStatus === 'active' &&
    !currentOrganization.isSupportAccess &&
    !isOfflineId(workOrder.id) && (
      <>
        {workOrder.status === 'completed' && (
          <OfficeReview key={'review-' + workOrder.id + user.id} org={currentOrganization.id} job={workOrder.id}
            open={searchParams.get('billing') === 'review'} />
        )}
        <PaymentFollowUp key={'payment-' + workOrder.id + user.id} org={currentOrganization.id} job={workOrder.id}
          open={searchParams.get('payments') === 'review'} delivery={searchParams.get('delivery')} />
      </>
    );

  const jobTools = (
    <>
      {user && currentOrganization.id === workOrder.organization_id &&
        !workOrder.is_historical && !isOfflineId(workOrder.id) &&
        (canUsePrivateNotes || workOrder.created_by === user.id) && (
        <RequestUpdates
          key={workOrder.id + user.id}
          order={workOrder}
          userId={user.id}
          staff={canUsePrivateNotes}
          locked={isWorkOrderLocked}
        />
      )}
      <EvidenceLink org={currentOrganization.id} context={{ subject: 'ticket', subjectId: workOrder.id }} />
      {permissionLevels.exportAudience === 'admin' && workOrder.status === 'completed' && (
        <ServiceFiles
          key={'file-' + workOrder.id}
          org={currentOrganization.id}
          equipment={workOrder.equipment_id}
          ticket={workOrder.id}
          checked={pmData?.status === 'completed'}
        />
      )}
      {(canCaptureCosts || workTimer.entryId) && (
        <LaborTimer hidePrices={!canViewWorkOrderCosts} key={'labor-' + workOrder.id} timer={workTimer} workOrderId={workOrder.id} editable={canCaptureCosts} />
      )}
      {equipment && !isWorkOrderLocked && (
        <EquipmentQROpenWorkOrders
          key={'related-' + workOrder.id + '-' + (selectedEquipmentId || equipment.id)}
          organizationId={currentOrganization.id}
          equipmentId={selectedEquipmentId || equipment.id}
          currentOrderId={workOrder.id}
        />
      )}
    </>
  );

  return (
    <div className="min-h-screen bg-background texture-grain">
      <WorkOrderDetailsMobileHeader
        workOrder={{ title: workOrder.title }}
        showExports={permissionLevels.exportAudience !== 'none'}
        onOpenActionSheet={() => setShowMobileActionSheet(true)}
      />

      <WorkOrderDetailsDesktopHeader
        workOrder={workOrder}
        formMode={formMode}
        permissionLevels={permissionLevels}
        equipmentTeamId={equipment?.team_id}
        equipment={equipment ? {
          id: equipment.id,
          name: equipment.name,
          manufacturer: equipment.manufacturer,
          model: equipment.model,
          serial_number: equipment.serial_number,
          status: equipment.status,
          location: equipment.location,
          customer_id: equipment.customer_id ?? null,
        } : null}
        pmData={pmData}
        organizationName={currentOrganization.name}
        organizationId={currentOrganization.id}
      />

      <div className={cn('p-4 lg:p-6', isMobile ? 'block' : 'grid grid-cols-1 lg:grid-cols-3 gap-6')}>
        <div
          className={cn(
            isMobile ? 'space-y-4' : 'lg:col-span-2 space-y-6',
            getMobileWorkOrderDetailsBottomPaddingClass({
              isMobile,
              showSyncBanner: showMobileSyncBanner,
            }),
          )}
        >
          {!isMobile && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {workOrder.has_pm && (permissionLevels.isManager || permissionLevels.isTechnician) && (
                  <Button
                    variant={canCompletePmGate || isWorkOrderLocked ? 'outline' : 'default'}
                    onClick={scrollToPMSection}
                  >
                    {canCompletePmGate || isWorkOrderLocked ? 'View PM' : getPMActionLabel(pmChecklist)}
                  </Button>
                )}
                <Button variant="outline" onClick={scrollToCostsSection}>Parts &amp; labor</Button>
                <Button variant="outline" onClick={() => notesSectionRef.current?.scrollIntoView({ block: 'start' })}>
                  Notes &amp; activity
                </Button>
              </div>
              {officeReview}
              {jobTools}
            </>
          )}
          {isMobile ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium">{equipment?.name ?? workOrder.equipmentName}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {resolveWorkOrderAssignment(workOrder).name}
                    {isOverdue(workOrder.due_date, workOrder.status, workOrder.due_date_has_time) && (
                      <span className="font-medium text-destructive"> · Overdue</span>
                    )}
                  </p>
                </div>
                <span className="text-muted-foreground">{formatStatus(workOrder.status)}</span>
              </div>
              {officeReview}
              <WorkOrderDetailsMobileContent
                workOrder={workOrder}
                equipment={equipment}
                pmData={pmData}
                currentOrganization={currentOrganization}
                permissionLevels={permissionLevels}
                pmChecklist={pmChecklist}
                pmLoading={pmLoading}
                access={{
                  isWorkOrderLocked,
                  canAddNotes,
                  noteComposerLockMessage,
                  canUsePrivateNotes,
                  canUpload,
                  canAddCosts,
                  canEditCosts,
                  canViewWorkOrderCosts,
                }}
                hideInlineNoteAddButton={hideInlineNoteAddButton}
                shouldAutoOpenNoteForm={shouldAutoOpenNoteForm}
                openNoteFormTrigger={openNoteFormTrigger}
                openCaptureTrigger={openCaptureTrigger}
                jobTools={jobTools}
                isActionPending={mobileStatusMutation.isPending || fieldAcceptanceMutation.isPending}
                onParts={canCaptureCosts ? scrollToCostsSection : undefined}
                footerRoleEligible={footerRoleEligible}
                syncState={syncState}
                teamSummary={teamSummary}
                assigneeNameSummary={assigneeNameSummary}
                mobileAssigneeSummary={mobileAssigneeSummary}
                mobileReviewOpen={mobileReviewOpen}
                onMobileReviewOpenChange={setMobileReviewOpen}
                pmSectionRef={pmSectionRef}
                notesSectionRef={notesSectionRef}
                costsSectionRef={costsSectionRef}
                stagger={stagger}
                onAcceptWorkOrder={() => setShowFieldAcceptDialog(true)}
                onStartWork={startMobileWorkOrder}
                onResumeWork={pauseResumeMobileWorkOrder}
                onPutAssignedOnHold={putAssignedMobileWorkOrderOnHold}
                onContinueChecklist={scrollToPMSection}
                onAddNote={openNotesComposer}
                onAddPhoto={openPhotoCapture}
                onComplete={() => setShowMobileCompleteDialog(true)}
                onRetrySync={offlineQueue.retryFailed}
                canEditInlineFields={canEditInlineFields}
                descriptionLockMessage={descriptionLockMessage}
                canEditAssignment={canEditAssignment}
                onSaveDescription={handleSaveDescription}
                equipmentLocationEdit={equipmentLocationEdit}
                canManagePM={canManagePM}
                onManagePM={() => setShowPMManagementDialog(true)}
                onPMUpdate={handlePMUpdate}
                baseCanAddNotes={baseCanAddNotes}
                onStatusUpdate={handleStatusUpdate}
              />
            </>
          ) : (
            <WorkOrderDetailsDesktopContent
              costsSectionRef={costsSectionRef}
              workOrder={workOrder}
              equipment={equipment}
              pmData={pmData}
              currentOrganization={currentOrganization}
              permissionLevels={permissionLevels}
              selectedEquipmentId={selectedEquipmentId}
              pmLoading={pmLoading}
              isWorkOrderLocked={isWorkOrderLocked}
              canAddNotes={canAddNotes}
              noteComposerLockMessage={noteComposerLockMessage}
              canUsePrivateNotes={canUsePrivateNotes}
              canUpload={canUpload}
              canAddCosts={canAddCosts}
              canEditCosts={canEditCosts}
              canViewWorkOrderCosts={canViewWorkOrderCosts}
              hideInlineNoteAddButton={hideInlineNoteAddButton}
              shouldAutoOpenNoteForm={shouldAutoOpenNoteForm}
              openNoteFormTrigger={openNoteFormTrigger}
              teamData={teamData}
              assigneeData={assigneeData}
              pmSectionRef={pmSectionRef}
              notesSectionRef={notesSectionRef}
              stagger={stagger}
              onPMUpdate={handlePMUpdate}
              canEditInlineFields={canEditInlineFields}
              descriptionLockMessage={descriptionLockMessage}
              onSaveDescription={handleSaveDescription}
              equipmentLocationEdit={equipmentLocationEdit}
              canManagePM={canManagePM}
              onManagePM={() => setShowPMManagementDialog(true)}
            />
          )}
        </div>

        <WorkOrderDetailsSidebar
          workOrder={workOrder}
          equipment={equipment}
          pmData={pmData}
          formMode={formMode}
          permissionLevels={permissionLevels}
          currentOrganization={currentOrganization}
          showMobileSidebar={showMobileSidebar}
          onCloseMobileSidebar={() => setShowMobileSidebar(false)}
          team={workOrder.team}
          isWorkOrderLocked={isWorkOrderLocked}
          baseCanAddNotes={baseCanAddNotes}
          onStatusUpdate={handleStatusUpdate}
          canViewWorkOrderCosts={canViewWorkOrderCosts}
        />
      </div>

      <WorkOrderDetailsOverlays
        isMobile={isMobile}
        workOrder={workOrder}
        organizationId={currentOrganization.id}
        equipmentTeamId={equipment?.team_id}
        permissionLevels={permissionLevels}
        canAddNotes={canAddNotes}
        canCaptureCosts={canCaptureCosts}
        canCompletePmGate={canCompletePmGate}
        showMobileActionFooter={showMobileActionFooter}
        pmActionLabel={getPMActionLabel(pmChecklist)}
        syncState={syncState}
        workTimer={workTimer}
        showMobilePDFDialog={showMobilePDFDialog}
        onMobilePDFDialogOpenChange={setShowMobilePDFDialog}
        mobilePdfDialogFocusDrive={mobilePdfDialogFocusDrive}
        onOpenMobilePdfDialog={() => openMobilePdfDialog(false)}
        onOpenMobileDrivePdfDialog={() => openMobilePdfDialog(true)}
        onMobilePDFExport={exports.handleMobilePDFExport}
        isMobilePDFGenerating={exports.isMobilePDFGenerating}
        isGoogleWorkspaceConnected={exports.isGoogleWorkspaceConnected}
        googleDocsDestination={exports.googleDocsDestination}
        onMobileSaveToDrive={exports.handleMobileSaveToDrive}
        isMobileSavingToDrive={exports.isMobileSavingToDrive}
        showMobileActionSheet={showMobileActionSheet}
        onMobileActionSheetOpenChange={setShowMobileActionSheet}
        onDownloadWorksheet={exports.handleMobileDownloadWorksheet}
        isMobileWorksheetGenerating={exports.isMobileWorksheetGenerating}
        onDownloadXlsx={() => exports.exportSingle(workOrder.id)}
        isExportingXlsx={exports.isExportingSingle}
        onDownloadCsv={() => exports.exportSingleCsv(workOrder.id)}
        isExportingCsv={exports.isExportingSingleCsv}
        onDownloadDocx={() => exports.exportSingleDocx(workOrder.id)}
        isExportingDocx={exports.isExportingSingleDocx}
        docxDisabled={!exports.canExportGoogleDoc}
        onDriveDocs={() => exports.exportSingleToDocs(workOrder.id)}
        isExportingToDocs={exports.isExportingSingleToDocs}
        onDriveSheets={() => exports.exportSingleToSheets(workOrder.id)}
        isExportingToSheets={exports.isExportingSingleToSheets}
        isExportBusy={exports.isExportBusy}
        showMobileCompleteDialog={showMobileCompleteDialog}
        onMobileCompleteDialogOpenChange={setShowMobileCompleteDialog}
        mobileStatusMutation={mobileStatusMutation}
        onCompleteMobileWorkOrder={completeMobileWorkOrder}
        showFieldAcceptDialog={showFieldAcceptDialog}
        onFieldAcceptDialogClose={() => setShowFieldAcceptDialog(false)}
        onFieldAcceptComplete={handleFieldAcceptComplete}
        fieldAcceptanceMutation={fieldAcceptanceMutation}
        onOpenNotesComposer={openNotesComposer}
        onScrollToCosts={scrollToCostsSection}
        onStartMobileWorkOrder={startMobileWorkOrder}
        onPutAssignedMobileWorkOrderOnHold={putAssignedMobileWorkOrderOnHold}
        onPauseResumeMobileWorkOrder={pauseResumeMobileWorkOrder}
        onOpenCompleteDialog={() => setShowMobileCompleteDialog(true)}
        onScrollToChecklist={scrollToPMSection}
        onRequestAccept={() => setShowFieldAcceptDialog(true)}
        onRetrySync={offlineQueue.retryFailed}
        onShowWorkOrderQr={() => setShowWorkOrderQr(true)}
      />

      <WorkOrderQRCodeDisplay
        open={showWorkOrderQr}
        onClose={() => setShowWorkOrderQr(false)}
        workOrderId={workOrder.id}
        workOrderTitle={workOrder.title}
        identity={{ ...workOrder, equipmentName: equipment?.name ?? workOrder.equipmentName }}
        onPrintFieldWorksheet={() => void exports.handleMobileDownloadWorksheet()}
        isPrintingWorksheet={exports.isMobileWorksheetGenerating}
        showFieldWorksheet={permissionLevels.exportAudience === 'admin' && !isWorkOrderLocked}
      />

      <PMChangeWarningDialog
        open={showPMWarning}
        onOpenChange={setShowPMWarning}
        onConfirm={() => {
          void handleConfirmPMChangeFromDetails();
        }}
        onCancel={handleCancelPMChangeFromDetails}
        changeType={pmChangeType}
        hasExistingNotes={pmWarningDetails.hasNotes}
        hasCompletedItems={pmWarningDetails.hasCompletedItems}
      />

      <WorkOrderPMManagementDialog
        open={showPMManagementDialog}
        onClose={() => setShowPMManagementDialog(false)}
        workOrder={workOrder}
        pmData={pmData}
        equipment={
          equipment
            ? {
                id: equipment.id,
                name: equipment.name,
                default_pm_template_id: equipment.default_pm_template_id ?? null,
              }
            : null
        }
        equipmentId={selectedEquipmentId || workOrder.equipment_id}
        pmLoading={pmLoading}
        isUpdating={isUpdatingWorkOrder}
        onRetry={retryPM}
        onSave={handleSavePMManagement}
      />
    </div>
  );
};

export default WorkOrderDetails;
