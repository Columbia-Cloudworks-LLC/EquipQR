import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ExternalLink, Wrench } from 'lucide-react';
import { WorkOrderPMChecklist } from '@/features/work-orders/components/WorkOrderPMChecklist';
import type { WorkOrderFormData } from '@/features/work-orders/hooks/useWorkOrderForm';
import type { WorkOrderPMChecklistSetValue } from '@/features/work-orders/hooks/useWorkOrderPMChecklist';
import type { WorkOrder } from '@/features/work-orders/types/workOrder';
import type { PreventativeMaintenance } from '@/features/pm-templates/services/preventativeMaintenanceService';
import { getPMChecklistStats } from '../utils/pmChecklistStats';
import { WORK_ORDER_PM_MANAGEMENT_DOCS_URL } from '@/lib/documentationUrl';

interface WorkOrderPMManagementDialogProps {
  open: boolean;
  onClose: () => void;
  workOrder: WorkOrder;
  pmData?: PreventativeMaintenance | null;
  equipment?: {
    id: string;
    name: string;
    default_pm_template_id?: string | null;
  } | null;
  equipmentId: string;
  pmLoading?: boolean;
  onRetry: () => void;
  isUpdating?: boolean;
  onSave: (data: WorkOrderFormData, originalHasPM: boolean, equipmentId: string) => Promise<void>;
}

export function WorkOrderPMManagementDialog({
  open,
  onClose,
  workOrder,
  pmData,
  equipment,
  equipmentId,
  pmLoading = false,
  onRetry,
  isUpdating = false,
  onSave,
}: WorkOrderPMManagementDialogProps) {
  const [unlinkedAction, setUnlinkedAction] = useState<'keep' | 'replace' | 'remove'>('keep');
  const [pmTemplateId, setPmTemplateId] = useState<string | null>(
    pmData?.template_id ?? null,
  );

  useEffect(() => {
    if (!open) return;
    if (workOrder.has_pm && pmLoading) return;
    setPmTemplateId(pmData?.template_id ?? null);
    setUnlinkedAction('keep');
  }, [open, workOrder.id, pmData?.id, pmData?.template_id, workOrder.has_pm, pmLoading]);

  const hasPM = workOrder.has_pm && pmLoading ? true : Boolean(pmTemplateId);
  // A recorded checklist can outlive its template. An absent template is not a removal request.
  const unlinked = workOrder.has_pm && !pmData?.template_id;
  const pmReady = !pmLoading && (!workOrder.has_pm || !!pmData);
  const changed = unlinked
    ? unlinkedAction === 'remove' || (unlinkedAction === 'replace' && !!pmTemplateId)
    : pmTemplateId !== (pmData?.template_id ?? null);
  const destructive = pmReady && workOrder.has_pm && changed;
  const { progress: saved } = getPMChecklistStats(pmData?.checklist_data);
  const canSave = pmReady && changed && !isUpdating;

  const values = useMemo(
    () => ({ hasPM, pmTemplateId }),
    [hasPM, pmTemplateId],
  );

  const setValue = useCallback<WorkOrderPMChecklistSetValue>(
    (field, value) => {
      if (field === 'hasPM') {
        if (!value) {
          setPmTemplateId(null);
        }
        return;
      }
      if (field === 'pmTemplateId') {
        setPmTemplateId(typeof value === 'string' ? value : null);
      }
    },
    [],
  );

  const selectedEquipment = useMemo(() => {
    if (!equipment) {
      return {
        id: equipmentId,
        name: 'Equipment',
        default_pm_template_id: null as string | null,
      };
    }
    return {
      id: equipment.id,
      name: equipment.name,
      default_pm_template_id: equipment.default_pm_template_id ?? null,
    };
  }, [equipment, equipmentId]);

  const handleSave = async () => {
    if (!canSave) return;
    const formData: WorkOrderFormData = {
      title: workOrder.title,
      description: workOrder.description ?? '',
      equipmentId,
      priority: workOrder.priority,
      dueDate: workOrder.due_date ?? null,
      dueDateHasTime: workOrder.due_date_has_time,
      estimatedHours: workOrder.estimated_hours ?? null,
      equipmentWorkingHours: null,
      quickBooksSyncReady: false,
      hasPM,
      pmTemplateId: hasPM ? pmTemplateId : null,
      assigneeId: workOrder.assignee_id ?? null,
      isHistorical: workOrder.is_historical ?? false,
    };

    await onSave(formData, workOrder.has_pm, equipmentId);
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-lg flex-col overflow-hidden max-sm:p-4">
        <div className="-mx-1 min-h-0 space-y-4 overflow-y-auto overscroll-contain px-1 pb-1">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 pr-6">
              <Wrench className="h-5 w-5" />
              Manage PM Checklist
            </DialogTitle>
            <DialogDescription>
              {workOrder.has_pm
                ? 'Replacing or removing the checklist deletes its answers. Work order photos, notes, and costs stay attached.'
                : 'Choose a preventative maintenance checklist for this work order.'}
            </DialogDescription>
          </DialogHeader>

          {!pmReady ? (
            <div className="space-y-2">
              <p role="status">{pmLoading ? 'Loading checklist…' : 'Could not load the existing checklist.'}</p>
              {!pmLoading && <Button type="button" variant="outline" onClick={onRetry}>Try again</Button>}
            </div>
          ) : (
            <>
              {unlinked && (
                <fieldset className="space-y-3 rounded-lg border p-4 text-sm">
                  <legend className="px-1 font-semibold">Existing checklist</legend>
                  <p>This work order has a checklist with no linked template.</p>
                  {(['keep', 'replace', 'remove'] as const).map(action => (
                    <label key={action} className="flex min-h-10 cursor-pointer items-center gap-2">
                      <input type="radio" name="existing-checklist" value={action}
                        checked={unlinkedAction === action} disabled={isUpdating}
                        onChange={() => { setPmTemplateId(null); setUnlinkedAction(action); }} />
                      {{ keep: 'Keep this checklist', replace: 'Choose a replacement template', remove: 'Remove this checklist' }[action]}
                    </label>
                  ))}
                </fieldset>
              )}
              {(!unlinked || unlinkedAction === 'replace') && (
                <WorkOrderPMChecklist
                  values={values}
                  setValue={setValue}
                  selectedEquipment={selectedEquipment}
                  mode={unlinked ? 'replace' : 'manage'}
                  allowTemplateOverride
                />
              )}
            </>
          )}

          <p className="text-xs text-muted-foreground">
            <a
              href={WORK_ORDER_PM_MANAGEMENT_DOCS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground"
            >
              Learn more in the Help Center
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </p>
        </div>

        {destructive && (
          <p role="alert" className="shrink-0 break-words text-sm font-medium text-destructive">
            {hasPM ? 'Replacing' : 'Removing'} the checklist for “{workOrder.title}” will permanently delete {saved} saved {saved === 1 ? 'answer' : 'answers'}.
          </p>
        )}
        <DialogFooter className="shrink-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={isUpdating}>
            Cancel
          </Button>
          <Button type="button" variant={destructive ? 'destructive' : 'default'} onClick={() => { void handleSave(); }} disabled={!canSave}>
            {isUpdating ? 'Saving…' : destructive ? (hasPM ? 'Replace checklist' : 'Remove checklist') : 'Save PM Changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
