import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { WorkOrderHistoricalTimelineSection } from '@/features/work-orders/components/WorkOrderHistoricalTimelineSection';
import WorkOrderNotesSection from '@/features/work-orders/components/WorkOrderNotesSection';
import WorkOrderImagesSection from '@/features/work-orders/components/WorkOrderImagesSection';
import PMChecklistComponent from '@/features/work-orders/components/PMChecklistComponent';
import WorkOrderCostsSection from '@/features/work-orders/components/WorkOrderCostsSection';
import { WorkOrderDetailsPMInfo } from '@/features/work-orders/components/WorkOrderDetailsPMInfo';
import {
  WorkOrderAuditLogLink,
  WorkOrderCustomerContactsCard,
  WorkOrderPMChecklistLoadingCard,
} from '@/features/work-orders/components/WorkOrderDetailsSharedCards';
import { WorkOrderDetailsMobile } from '@/features/work-orders/components/WorkOrderDetailsMobile';
import { MobileWorkOrderCompactSummary } from '@/features/work-orders/components/MobileWorkOrderCompactSummary';
import { MobileWorkOrderStatusSheet } from '@/features/work-orders/components/MobileWorkOrderStatusSheet';
import { MobileWorkOrderFieldNextAction } from '@/features/work-orders/components/MobileWorkOrderFieldNextAction';
import { buildWorkOrderStatusActions } from '@/features/work-orders/utils/buildWorkOrderStatusActions';
import { useWorkOrderStatusChangeHandlers } from '@/features/work-orders/hooks/useWorkOrderStatusChangeHandlers';
import type {
  QuickBooksInvoiceStatus,
  WorkOrder,
  WorkOrderEmbeddedEquipment,
  WorkOrderStatus,
} from '@/features/work-orders/types/workOrder';
import type { EquipmentWithTeam } from '@/features/equipment/services/EquipmentService';
import type { EquipmentLocationEditProps } from '@/components/location/equipmentLocationEditProps';
import type {
  PreventativeMaintenance,
  UpdatePMData,
} from '@/features/pm-templates/services/preventativeMaintenanceService';
import { getPMActionLabel, type PMChecklistStats } from '@/features/work-orders/utils/pmChecklistStats';
import type {
  AssigneeNameSummary,
  MobileAssigneeSummary,
  TeamSummary,
} from '@/features/work-orders/utils/workOrderDetailsViewModel';
import { WorkOrderPMManagementActions } from '@/features/work-orders/components/WorkOrderPMManagementActions';
import { WorkOrderDetailsStatusLockWarning } from '@/features/work-orders/components/WorkOrderDetailsStatusLockWarning';
import type { WorkOrderLike } from '@/features/work-orders/utils/workOrderTypeConversion';

type StaggerProps = (index: number) => {
  className?: string;
  style?: React.CSSProperties;
};

type WorkOrderDetailsEquipment = EquipmentWithTeam | WorkOrderEmbeddedEquipment;

/** What the viewer may do on this work order (lock state plus note/photo/cost permissions). */
export interface WorkOrderDetailsMobileAccess {
  isWorkOrderLocked: boolean;
  canAddNotes: boolean;
  noteComposerLockMessage?: string;
  canUsePrivateNotes: boolean;
  canUpload: boolean;
  canAddCosts: boolean;
  canEditCosts: boolean;
  canViewWorkOrderCosts: boolean;
}

export interface WorkOrderDetailsMobileContentProps {
  workOrder: WorkOrder;
  equipment?: WorkOrderDetailsEquipment;
  pmData?: PreventativeMaintenance | null;
  currentOrganization: { id: string; name: string; scanLocationCollectionEnabled?: boolean };
  permissionLevels: {
    isManager: boolean;
    isTechnician: boolean;
  };
  pmChecklist: PMChecklistStats;
  pmLoading: boolean;
  access: WorkOrderDetailsMobileAccess;
  hideInlineNoteAddButton: boolean;
  shouldAutoOpenNoteForm: boolean;
  openNoteFormTrigger: number;
  openCaptureTrigger: number;
  jobTools?: React.ReactNode;
  isActionPending?: boolean;
  onParts?: () => void;
  footerRoleEligible: boolean;
  syncState: {
    isOnline: boolean;
    isSyncing: boolean;
    pendingCount: number;
    failedCount: number;
  };
  teamSummary?: TeamSummary;
  assigneeNameSummary?: AssigneeNameSummary;
  mobileAssigneeSummary?: MobileAssigneeSummary;
  mobileReviewOpen: boolean;
  onMobileReviewOpenChange: (open: boolean) => void;
  pmSectionRef: React.RefObject<HTMLDivElement | null>;
  notesSectionRef: React.RefObject<HTMLDivElement | null>;
  costsSectionRef: React.RefObject<HTMLDivElement | null>;
  stagger: StaggerProps;
  onAcceptWorkOrder: () => void;
  onStartWork: () => void;
  onResumeWork: () => void;
  onPutAssignedOnHold: () => void;
  onContinueChecklist: () => void;
  onAddNote: () => void;
  onAddPhoto: () => void;
  onComplete: () => void;
  onRetrySync: () => void;
  canEditInlineFields?: boolean;
  descriptionLockMessage?: string;
  canEditAssignment?: boolean;
  onSaveDescription?: (description: string) => Promise<void>;
  equipmentLocationEdit?: EquipmentLocationEditProps;
  canManagePM?: boolean;
  onManagePM?: () => void;
  onPMUpdate?: () => void;
  baseCanAddNotes?: boolean;
  onStatusUpdate?: (newStatus: WorkOrderLike['status']) => void;
}

export function WorkOrderDetailsMobileContent({
  workOrder,
  equipment,
  pmData,
  currentOrganization,
  permissionLevels,
  pmChecklist,
  pmLoading,
  access,
  hideInlineNoteAddButton,
  shouldAutoOpenNoteForm,
  openNoteFormTrigger,
  openCaptureTrigger,
  jobTools,
  isActionPending,
  onParts,
  footerRoleEligible,
  syncState,
  teamSummary,
  assigneeNameSummary,
  mobileAssigneeSummary,
  mobileReviewOpen,
  onMobileReviewOpenChange,
  pmSectionRef,
  notesSectionRef,
  costsSectionRef,
  stagger,
  onAcceptWorkOrder,
  onStartWork,
  onResumeWork,
  onPutAssignedOnHold,
  onContinueChecklist,
  onAddNote,
  onAddPhoto,
  onComplete,
  onRetrySync,
  canEditInlineFields = false,
  descriptionLockMessage,
  canEditAssignment = false,
  onSaveDescription,
  equipmentLocationEdit,
  canManagePM = false,
  onManagePM,
  onPMUpdate,
  baseCanAddNotes = false,
  onStatusUpdate,
}: WorkOrderDetailsMobileContentProps) {
  const {
    isWorkOrderLocked,
    canAddNotes,
    noteComposerLockMessage,
    canUsePrivateNotes,
    canUpload,
    canAddCosts,
    canEditCosts,
    canViewWorkOrderCosts,
  } = access;
  const [showStatusSheet, setShowStatusSheet] = useState(false);
  const [showCancelDialog, setShowCancelDialog] = useState(false);

  const {
    updateStatusMutation,
    acceptanceMutation,
    isManager,
    isTechnician,
    canPerformStatusActions,
    canCompleteWorkOrder,
  } = useWorkOrderStatusChangeHandlers(
    {
      id: workOrder.id,
      status: workOrder.status,
      has_pm: workOrder.has_pm ?? false,
      assignee_id: workOrder.assignee_id,
      created_by: workOrder.created_by,
      updated_at: workOrder.updated_at,
    },
    currentOrganization.id,
    () => {
      setShowStatusSheet(false);
      onAcceptWorkOrder();
    },
    () => {
      setShowStatusSheet(false);
      setShowCancelDialog(true);
    },
    () => {
      setShowStatusSheet(false);
      onComplete();
    },
  );

  const canChangeStatus =
    footerRoleEligible &&
    !isWorkOrderLocked &&
    workOrder.status !== 'completed' &&
    workOrder.status !== 'cancelled' &&
    canPerformStatusActions();

  const routeStatusChange = useCallback(
    (newStatus: WorkOrderStatus) => {
      setShowStatusSheet(false);

      switch (newStatus) {
        case 'accepted':
          onAcceptWorkOrder();
          return;
        case 'in_progress':
          if (workOrder.status === 'on_hold') {
            onResumeWork();
          } else {
            onStartWork();
          }
          return;
        case 'on_hold':
          if (workOrder.status === 'assigned' || workOrder.status === 'accepted') {
            onPutAssignedOnHold();
          } else {
            onResumeWork();
          }
          return;
        case 'completed':
          onComplete();
          return;
        case 'cancelled':
          setShowCancelDialog(true);
          return;
        default:
          return;
      }
    },
    [
      onAcceptWorkOrder,
      onComplete,
      onPutAssignedOnHold,
      onResumeWork,
      onStartWork,
      workOrder.status,
    ],
  );

  const statusActions = useMemo(
    () =>
      buildWorkOrderStatusActions({
        status: workOrder.status,
        assigneeId: workOrder.assignee_id,
        canPerformStatusActions: canChangeStatus,
        isManager,
        isTechnician,
        canComplete: Boolean(canCompleteWorkOrder()),
        onStatusChange: routeStatusChange,
      }),
    [
      canChangeStatus,
      canCompleteWorkOrder,
      isManager,
      isTechnician,
      routeStatusChange,
      workOrder.assignee_id,
      workOrder.status,
    ],
  );

  const handleConfirmCancel = useCallback(async () => {
    try {
      await updateStatusMutation.mutateAsync({
        workOrderId: workOrder.id,
        newStatus: 'cancelled',
        serverUpdatedAt: workOrder.updated_at ?? undefined,
      });
      setShowCancelDialog(false);
    } catch {
      // Mutation surfaces errors via toast/global handler
    }
  }, [updateStatusMutation, workOrder.id, workOrder.updated_at]);

  return (
    <>
      <div {...stagger(0)}>
        <MobileWorkOrderFieldNextAction
          workOrder={{
            id: workOrder.id,
            status: workOrder.status,
            assignee_id: workOrder.assignee_id,
            has_pm: workOrder.has_pm ?? false,
            updated_at: workOrder.updated_at,
          }}
          pm={{
            status: pmData?.status,
            progress: pmChecklist.progress,
            total: pmChecklist.total,
          }}
          permissions={{
            canAddNotes,
            canUpload,
            canWork:
              canChangeStatus &&
              (permissionLevels.isManager || permissionLevels.isTechnician),
          }}
          sync={syncState}
          isActionPending={isActionPending}
          onParts={onParts}
          onAcceptWorkOrder={onAcceptWorkOrder}
          onStartWork={onStartWork}
          onResumeWork={onResumeWork}
          onContinueChecklist={onContinueChecklist}
          onAddNote={onAddNote}
          onAddPhoto={onAddPhoto}
          onComplete={onComplete}
          onRetrySync={onRetrySync}
        />
      </div>

      {jobTools}

      <MobileWorkOrderCompactSummary
        workOrder={{
          id: workOrder.id,
          status: workOrder.status,
          priority: workOrder.priority,
          completed_date: workOrder.completed_date,
          due_date: workOrder.due_date ?? undefined,
          due_date_has_time: workOrder.due_date_has_time ?? false,
          assignee_id: workOrder.assignee_id,
          updated_at: workOrder.updated_at,
          equipment_id: workOrder.equipment_id,
          organization_id: workOrder.organization_id,
          equipmentTeamId: equipment?.team_id,
          invoice_status: canViewWorkOrderCosts ? (workOrder.invoiceStatus ?? workOrder.invoice_status) as QuickBooksInvoiceStatus | null : null,
          quickbooks_invoice_number: canViewWorkOrderCosts ? workOrder.quickbooks_invoice_number : null,
          invoice_balance_cents: canViewWorkOrderCosts ? workOrder.invoice_balance_cents : null,
          invoice_paid_at: canViewWorkOrderCosts ? workOrder.invoice_paid_at : null,
        }}
        assignee={assigneeNameSummary}
        organizationId={currentOrganization.id}
        canEditFields={canEditInlineFields}
        canEditAssignment={canEditAssignment}
        canChangeStatus={canChangeStatus}
        onStatusPress={canChangeStatus ? () => setShowStatusSheet(true) : undefined}
      />

      <MobileWorkOrderStatusSheet
        open={showStatusSheet}
        onOpenChange={setShowStatusSheet}
        currentStatus={workOrder.status}
        actions={statusActions.map(action =>
          action.label === 'Complete' && action.disabled && workOrder.has_pm && pmData?.status !== 'completed'
            ? {
                ...action,
                label: getPMActionLabel(pmChecklist),
                disabled: false,
                description: 'Complete the checklist before finishing this work order.',
                action: onContinueChecklist,
              }
            : action,
        )}
        isPending={updateStatusMutation.isPending || acceptanceMutation.isPending}
      />

      <AlertDialog open={showCancelDialog} onOpenChange={setShowCancelDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel work order?</AlertDialogTitle>
            <AlertDialogDescription>
              This work order will be marked as cancelled. Logged hours, notes, and costs are preserved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={updateStatusMutation.isPending}>Go back</AlertDialogCancel>
            <AlertDialogAction
              disabled={updateStatusMutation.isPending}
              onClick={() => void handleConfirmCancel()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {updateStatusMutation.isPending ? 'Cancelling...' : 'Cancel work order'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <WorkOrderDetailsStatusLockWarning
        workOrder={workOrder}
        pmStatus={pmData?.status}
        isWorkOrderLocked={isWorkOrderLocked}
        baseCanAddNotes={baseCanAddNotes}
        isAdmin={permissionLevels.isManager}
        onStatusUpdate={onStatusUpdate}
      />

      <WorkOrderCustomerContactsCard
        customerId={equipment?.customer_id}
        canView={permissionLevels.isManager || permissionLevels.isTechnician}
      />

      <div {...stagger(1)}>
        <WorkOrderDetailsMobile
          workOrder={{
            ...workOrder,
            created_at: workOrder.created_date,
            due_date: workOrder.due_date ?? undefined,
            estimated_hours: workOrder.estimated_hours ?? undefined,
            equipment_working_hours_at_creation:
              workOrder.equipment_working_hours_at_creation ?? undefined,
            has_pm: workOrder.has_pm ?? undefined,
            pm_status: pmData?.status as UpdatePMData['status'],
            pm_progress: pmChecklist.progress,
            pm_total: pmChecklist.total,
          }}
          equipment={equipment}
          team={teamSummary}
          assignee={mobileAssigneeSummary}
          organizationId={currentOrganization.id}
          scanLocationCollectionEnabled={currentOrganization.scanLocationCollectionEnabled}
          effectiveLocation={workOrder.effectiveLocation}
          canEditDescription={canEditInlineFields}
          descriptionLockMessage={descriptionLockMessage}
          onSaveDescription={onSaveDescription}
          equipmentLocationEdit={equipmentLocationEdit}
        />
      </div>

      <WorkOrderPMManagementActions
        canManage={canManagePM}
        hasPm={workOrder.has_pm}
        onManage={() => onManagePM?.()}
        className="mb-2"
      />

      {workOrder.has_pm && (permissionLevels.isManager || permissionLevels.isTechnician) && (
        <div {...stagger(2)}>
          <div ref={pmSectionRef} className="scroll-mt-20">
            {pmData && (
              <PMChecklistComponent
                pm={pmData}
                onUpdate={onPMUpdate ?? (() => undefined)}
                readOnly={isWorkOrderLocked || !canManagePM}
                isAdmin={permissionLevels.isManager}
                workOrder={workOrder}
                equipment={equipment}
                team={teamSummary}
                organization={currentOrganization}
                assignee={mobileAssigneeSummary}
              />
            )}
            {pmLoading && <WorkOrderPMChecklistLoadingCard />}
          </div>
        </div>
      )}

      <div {...stagger(3)}>
        <WorkOrderImagesSection
          workOrderId={workOrder.id}
          organizationId={workOrder.organization_id}
          canUpload={canUpload}
          showPrivateNotes={canUsePrivateNotes}
          primaryImageId={workOrder.primary_image_id}
        />
      </div>

      <div {...stagger(4)}>
        <div ref={notesSectionRef} className="scroll-mt-20">
          <WorkOrderNotesSection
            workOrderId={workOrder.id}
            workOrderTitle={workOrder.title}
            workOrderTeamId={workOrder.equipmentTeamId ?? undefined}
            canAddNotes={canAddNotes}
            readOnly={isWorkOrderLocked}
            composerLockMessage={noteComposerLockMessage}
            showPrivateNotes={canUsePrivateNotes}
            showLaborHours
            isHistorical={Boolean(workOrder.is_historical)}
            canEditNoteTimestamps={permissionLevels.isManager}
            hideInlineAddButton={hideInlineNoteAddButton}
            autoOpenForm={shouldAutoOpenNoteForm}
            openFormTrigger={openNoteFormTrigger}
            openCaptureTrigger={openCaptureTrigger}
          />
        </div>
      </div>

        <div {...stagger(5)} ref={costsSectionRef} className="scroll-mt-20">
          <WorkOrderCostsSection
            hidePrices={!canViewWorkOrderCosts}
            workOrderId={workOrder.id}
            workOrderTitle={workOrder.title}
            canAddCosts={canAddCosts && !isWorkOrderLocked}
            canEditCosts={canEditCosts && !isWorkOrderLocked}
            primaryEquipmentId={workOrder.equipment_id}
            variant="mobileField"
          />
        </div>

      <div {...stagger(6)}>
        <section className="border-t pt-2">
          <Collapsible open={mobileReviewOpen} onOpenChange={onMobileReviewOpenChange}>
            <h2>
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
                >
                  <span className="text-lg font-semibold">Events &amp; Times</span>
                  <ChevronDown
                    className={cn(
                      'h-5 w-5 text-muted-foreground transition-transform',
                      mobileReviewOpen && 'rotate-180',
                    )}
                    aria-hidden
                  />
                </button>
              </CollapsibleTrigger>
            </h2>
            <CollapsibleContent>
              <div className="space-y-4 pt-2">
                <WorkOrderDetailsPMInfo
                  workOrder={{ has_pm: workOrder.has_pm }}
                  pmData={pmData}
                  permissionLevels={permissionLevels}
                />

                <WorkOrderHistoricalTimelineSection
                  workOrder={workOrder}
                  showDetailedHistory={permissionLevels.isManager}
                  canEditTimeline={permissionLevels.isManager}
                />

                {permissionLevels.isManager && (
                  <WorkOrderAuditLogLink workOrderId={workOrder.id} />
                )}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </section>
      </div>
    </>
  );
}
