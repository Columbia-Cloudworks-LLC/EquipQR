import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { WorkOrderStatus } from '@/features/work-orders/types/workOrder';
import type { WorkOrder } from '@/features/work-orders/types/workOrder';
import { useWorkOrderStatusUpdate } from '@/features/work-orders/hooks/useWorkOrderStatusUpdate';
import { useWorkOrderAcceptance } from '@/features/work-orders/hooks/useWorkOrderAcceptance';
import type { useWorkTimer } from '@/features/work-orders/hooks/useWorkTimer';

type WorkTimer = ReturnType<typeof useWorkTimer>;

type UseWorkOrderDetailsMobileWorkflowParams = {
  workOrder: Pick<WorkOrder, 'id' | 'status' | 'updated_at'> | null | undefined;
  organizationId?: string;
  workTimer: WorkTimer;
};

export function useWorkOrderDetailsMobileWorkflow({
  workOrder,
  organizationId,
  workTimer,
}: UseWorkOrderDetailsMobileWorkflowParams) {
  const [showMobileActionSheet, setShowMobileActionSheet] = useState(false);
  const [showMobileCompleteDialog, setShowMobileCompleteDialog] = useState(false);
  const [showFieldAcceptDialog, setShowFieldAcceptDialog] = useState(false);
  const [showMobilePDFDialog, setShowMobilePDFDialog] = useState(false);
  const [mobilePdfDialogFocusDrive, setMobilePdfDialogFocusDrive] = useState(false);
  const [mobileReviewOpen, setMobileReviewOpen] = useState(false);

  const openMobilePdfDialog = useCallback((focusDrive = false) => {
    setMobilePdfDialogFocusDrive(focusDrive);
    window.setTimeout(() => {
      setShowMobilePDFDialog(true);
    }, 0);
  }, []);

  const mobileStatusMutation = useWorkOrderStatusUpdate();
  const fieldAcceptanceMutation = useWorkOrderAcceptance();

  const action = useRef(0);
  useLayoutEffect(() => () => { action.current++; }, [organizationId, workOrder?.id]);

  const updateMobileStatus = useCallback(
    (newStatus: WorkOrderStatus, onSuccess?: () => void) => {
      if (!workOrder) return;
      const request = ++action.current;
      mobileStatusMutation.mutate(
        {
          workOrderId: workOrder.id,
          newStatus,
          serverUpdatedAt: workOrder.updated_at ?? undefined,
        },
        { onSuccess: () => { if (request === action.current) onSuccess?.(); } },
      );
    },
    [mobileStatusMutation, workOrder],
  );

  const startMobileWorkOrder = useCallback(() => {
    updateMobileStatus('in_progress', () => {
      workTimer.start();
    });
  }, [updateMobileStatus, workTimer]);

  const putAssignedMobileWorkOrderOnHold = useCallback(() => {
    updateMobileStatus('on_hold');
  }, [updateMobileStatus]);

  // A toast can outlive the render that paused the clock. Undo needs both
  // the paused timer and the latest server version of this same order.
  const latest = useRef({ workTimer, updateMobileStatus, workOrder });
  useLayoutEffect(() => {
    latest.current = { workTimer, updateMobileStatus, workOrder };
  }, [workTimer, updateMobileStatus, workOrder]);

  const pauseResumeMobileWorkOrder = useCallback(() => {
    if (!workOrder) return;
    const newStatus: WorkOrderStatus = workOrder.status === 'on_hold' ? 'in_progress' : 'on_hold';
    updateMobileStatus(newStatus, () => {
      if (newStatus === 'on_hold') {
        const pauseAction = action.current;
        latest.current.workTimer.pause();
        toast('Work order paused', {
          action: {
            label: 'Undo',
            onClick: () => {
              const current = latest.current;
              if (action.current !== pauseAction || !current.workOrder) return;
              // The mutation can finish before the status refetch, or queue offline.
              const awaitingRefresh = current.workOrder.status === 'in_progress' &&
                current.workOrder.updated_at === workOrder.updated_at;
              if (current.workOrder.status !== 'on_hold' && !awaitingRefresh) return;
              current.updateMobileStatus('in_progress', () => latest.current.workTimer.start());
            },
          },
          duration: 5000,
        });
      } else {
        workTimer.start();
      }
    });
  }, [updateMobileStatus, workOrder, workTimer]);

  const handleFieldAcceptComplete = useCallback(
    async (assigneeId?: string) => {
      if (!workOrder || !organizationId) return;
      await fieldAcceptanceMutation.mutateAsync({
        workOrderId: workOrder.id,
        organizationId,
        assigneeId,
      });
      setShowFieldAcceptDialog(false);
    },
    [fieldAcceptanceMutation, organizationId, workOrder],
  );

  const completeMobileWorkOrder = useCallback(() => {
    if (!workOrder) return;
    action.current++;
    const hoursWorked = Math.round((workTimer.elapsedSeconds / 3600) * 100) / 100;
    mobileStatusMutation.mutate(
      {
        workOrderId: workOrder.id,
        newStatus: 'completed',
        serverUpdatedAt: workOrder.updated_at ?? undefined,
      },
      {
        onSuccess: () => {
          workTimer.stopAndGetHours();
          setShowMobileCompleteDialog(false);
          if (hoursWorked > 0) {
            toast.success(`Timer stopped: ${hoursWorked.toFixed(2)} hours worked`);
          }
        },
      },
    );
  }, [mobileStatusMutation, workOrder, workTimer]);

  return {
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
  };
}
