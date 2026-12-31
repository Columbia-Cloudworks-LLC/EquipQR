import {useOrganization} from '@/contexts/OrganizationContext';
import { ChargeSources, describeSources, useChargeAllocations } from './ChargeSources';
import React, { useCallback, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { Edit2, Check, X, DollarSign, Package, Plus, Clock } from 'lucide-react';
import { WorkOrderCost } from '@/features/work-orders/services/workOrderCostsService';
import {
  calculateWorkOrderCostsSubtotal,
  formatWorkOrderCostCurrency,
} from '@/features/work-orders/utils/workOrderCostFormatters';
import { useWorkOrderCostsState, type WorkOrderCostItem } from '@/features/work-orders/hooks/useWorkOrderCostsState';
import { useIsMobile } from '@/hooks/use-mobile';
import { useInventoryAccess } from '@/features/inventory/hooks/useInventoryAccess';
import { InventoryPartSelector } from './InventoryPartSelector';
import WorkOrderCostsEditor from './WorkOrderCostsEditor';
import { WorkOrderCostLineList } from './WorkOrderCostLineList';
import { LaborCostDialog } from './LaborCostDialog';
import {
  WorkOrderCostDesktopReadOnlyRow,
  WorkOrderCostMobileReadOnlyRow,
} from './WorkOrderCostReadOnlyRows';
import { useInlineWorkOrderCostActions } from '@/features/work-orders/hooks/useInlineWorkOrderCostActions';
import { cn } from '@/lib/utils';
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

interface InlineEditWorkOrderCostsProps {
  hidePrices?: boolean;
  costs: WorkOrderCost[];
  workOrderId: string;
  equipmentIds: string[];
  canEdit: boolean;
  /** Short empty state + dual CTAs for mobile field costs card */
  compactMobile?: boolean;
}

const InlineEditWorkOrderCosts: React.FC<InlineEditWorkOrderCostsProps> = ({
  costs,
  workOrderId,
  equipmentIds,
  canEdit,
  hidePrices = false,
  compactMobile = false,
}) => {
  const { formatDate } = useFormatTimestamp();
  const isMobile = useIsMobile();
  const { canView, isPartsConsumer } = useInventoryAccess();
  const canPickParts = canView && equipmentIds.length > 0;
  const inventoryFirst = canPickParts && isPartsConsumer;
  const showInventoryShortcut = canPickParts && !inventoryFirst;
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showInventorySelector, setShowInventorySelector] = useState(false);
  const [costValidationPhase, setCostValidationPhase] = useState<'pristine' | 'dirty'>('pristine');

  const {
    costs: editCosts,
    addCost,
    addFilledCost,
    removeCost,
    updateCost,
    getNewCosts,
    getUpdatedCosts,
    getDeletedCosts,
    getInventoryInfo,
    validateCosts,
    resetCosts,
    resetCostsWithMinimum,
  } = useWorkOrderCostsState(costs);

  const {
    laborDialogOpen,
    setLaborDialogOpen,
    laborHours,
    setLaborHours,
    laborRate,
    setLaborRate,
    laborNote,
    setLaborNote,
    deleteConfirmOpen,
    setDeleteConfirmOpen,
    costToDelete,
    setCostToDelete,
    handleStartEdit,
    handleSave,
    handleCancel,
    handleAddFromInventory,
    handleConfirmLabor,
    handleRemoveCost,
    confirmDelete,
    resetLaborForm,
    savingLabor,
  } = useInlineWorkOrderCostActions({
    hidePrices,
    workOrderId,
    costs,
    isEditing,
    setIsEditing,
    setIsSaving,
    costValidationPhase,
    setCostValidationPhase,
    getNewCosts,
    getUpdatedCosts,
    getDeletedCosts,
    getInventoryInfo,
    validateCosts,
    resetCosts,
    resetCostsWithMinimum,
    removeCost,
    addFilledCost,
  });

  const org = useOrganization().currentOrganization?.id ?? '';
  const hasSavedParts = costs.some(c => !!c.inventory_item_id && !('_isPendingSync' in c && c._isPendingSync));
  const allocations = useChargeAllocations(org, workOrderId, isEditing && !hidePrices && hasSavedParts);
  const deleting = costs.find(c => c.id === costToDelete?.id);
  const unsynced = !!deleting && '_isPendingSync' in deleting && !!deleting._isPendingSync;
  const sources = costToDelete && allocations.data?.lines[costToDelete.id];
  const needsReconciliation = !unsynced && sources?.length === 0;
  const needsStockAction = costs.some(c => {
    const saved = allocations.data?.lines[c.id];
    if (!saved) return false;
    const next = editCosts.find(row => row.id === c.id)?.quantity ?? 0;
    return next > c.quantity || (!saved.length && next !== c.quantity);
  });
  const formatCurrency = formatWorkOrderCostCurrency;
  const calculateSubtotal = () => calculateWorkOrderCostsSubtotal(costs);

  const wrappedUpdateCost = useCallback(
    (id: string, field: keyof WorkOrderCostItem, value: string | number) => {
      setCostValidationPhase('dirty');
      updateCost(id, field, value);
    },
    [updateCost],
  );

  // A keyed row mounts once per add. Consume the request on that mount so
  // later layout switches and re-renders never take focus from another field.
  const focusNextDescription = React.useRef(false);
  const focusAddedDescription = useCallback((input: HTMLInputElement | null) => {
    if (input && focusNextDescription.current) {
      focusNextDescription.current = false;
      input.focus();
    }
  }, []);

  const addCustomItem = () => {
    focusNextDescription.current = true;
    setShowInventorySelector(false);
    // Opening an empty editor already creates the first editable row.
    if (!isEditing) {
      handleStartEdit();
    } else if (validateCosts()) {
      // Wait for input on a fresh row without clearing errors on earlier rows.
      setCostValidationPhase('pristine');
    }
    if (isEditing || costs.length > 0) addCost();
  };

  const handleAddCost = () => {
    if (inventoryFirst) {
      setShowInventorySelector(true);
      return;
    }
    addCustomItem();
  };

  // Show the picker without starting an edit. Cancelling leaves existing
  // draft rows alone and never creates an empty line on a new ticket.
  const inventorySelector = showInventorySelector && canPickParts && (
    <InventoryPartSelector
      hidePrices={hidePrices}
      open
      onClose={() => setShowInventorySelector(false)}
      onAddCustom={!hidePrices && inventoryFirst ? addCustomItem : undefined}
      equipmentIds={equipmentIds}
      onSelect={handleAddFromInventory}
    />
  );

  if (hidePrices) {
    return canEdit ? (
      <div className="flex flex-wrap gap-2 pt-3">
        {canPickParts && <Button type="button" variant="outline" onClick={() => setShowInventorySelector(true)}>
          <Package aria-hidden /> Add from inventory
        </Button>}
        <Button type="button" variant="outline" onClick={() => setLaborDialogOpen(true)}>
          <Clock aria-hidden /> Add labor
        </Button>
        {inventorySelector}
        <LaborCostDialog hidePrices
          open={laborDialogOpen}
          onOpenChange={(open) => {
            setLaborDialogOpen(open);
            if (!open) resetLaborForm();
          }}
          laborHours={laborHours}
          laborRate={laborRate}
          laborNote={laborNote}
          onLaborHoursChange={setLaborHours}
          onLaborRateChange={setLaborRate}
          onLaborNoteChange={setLaborNote}
          onConfirm={handleConfirmLabor}
          isPending={savingLabor}
        />
      </div>
    ) : null;
  }

  if (!canEdit && costs.length === 0) {
    return (
      <div className="flex items-center gap-2 py-3 px-4 text-sm text-muted-foreground">
        <DollarSign className="h-4 w-4 opacity-50" />
        <span>No costs recorded</span>
      </div>
    );
  }

  if (!canEdit) {
    return (
      <div className="space-y-4">
        {costs.length > 0 && (
          <WorkOrderCostLineList
            costs={costs}
            isMobile={isMobile}
            formatCurrency={formatCurrency}
            calculateSubtotal={calculateSubtotal}
            renderMobileCost={(cost) => (
              <WorkOrderCostMobileReadOnlyRow cost={cost} formatDate={formatDate} />
            )}
            renderDesktopCost={(cost) => (
              <WorkOrderCostDesktopReadOnlyRow cost={cost} formatDate={formatDate} />
            )}
            className="space-y-4"
          />
        )}
      </div>
    );
  }

  if (!isEditing) {
    return (
      <div>
        <div className={cn('flex flex-wrap items-center justify-between gap-2', compactMobile ? 'mb-2' : 'mb-4')}>
          <p className={cn('text-muted-foreground', compactMobile ? 'text-xs' : 'text-sm')}>
            {costs.length > 0
              ? `${costs.length} cost item${costs.length === 1 ? '' : 's'}`
              : 'No cost items yet'}
          </p>
          {costs.length > 0 && (
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" onClick={handleAddCost}>
                <Plus className="h-4 w-4" aria-hidden />
                {compactMobile ? 'Add cost' : 'Add Cost Item'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-11 w-11"
                onClick={handleStartEdit}
                aria-label="Edit costs"
                title="Edit costs"
              >
                <Edit2 className="h-4 w-4" aria-hidden />
              </Button>
            </div>
          )}
        </div>

        {costs.length > 0 ? (
          <WorkOrderCostLineList
            costs={costs}
            isMobile={isMobile}
            formatCurrency={formatCurrency}
            calculateSubtotal={calculateSubtotal}
            renderMobileCost={(cost) => (
              <WorkOrderCostMobileReadOnlyRow cost={cost} formatDate={formatDate} />
            )}
            renderDesktopCost={(cost) => (
              <WorkOrderCostDesktopReadOnlyRow cost={cost} formatDate={formatDate} />
            )}
            className={cn(compactMobile ? 'space-y-3' : 'space-y-4')}
          />
        ) : compactMobile ? (
          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="button" variant="default" size="sm" className="min-h-11 flex-1" onClick={handleAddCost}>
              <Plus className="h-4 w-4 mr-1.5" aria-hidden />
              Add cost
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 flex-1"
              onClick={() => setLaborDialogOpen(true)}
            >
              <Clock className="h-4 w-4 mr-1.5" aria-hidden />
              Add labor
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <DollarSign className="h-8 w-8 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">No costs recorded yet</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button type="button" variant="default" size="sm" onClick={handleAddCost}>
                <Plus className="h-4 w-4 mr-1.5" />
                Add Cost Item
              </Button>
              <Button variant="outline" size="sm" onClick={() => setLaborDialogOpen(true)}>
                <Clock className="h-4 w-4 mr-1.5" />
                Add labor
              </Button>
            </div>
          </div>
        )}
        {inventorySelector}
        <LaborCostDialog
          open={laborDialogOpen}
          onOpenChange={(open) => {
            setLaborDialogOpen(open);
            if (!open) resetLaborForm();
          }}
          laborHours={laborHours}
          laborRate={laborRate}
          laborNote={laborNote}
          onLaborHoursChange={setLaborHours}
          onLaborRateChange={setLaborRate}
          onLaborNoteChange={setLaborNote}
          onConfirm={handleConfirmLabor}
          isPending={savingLabor}
        />
      </div>
    );
  }

  const costsHasInlineError = costValidationPhase === 'dirty' && !validateCosts();

  return (
    <div className="overflow-x-clip space-y-3">
      {allocations.isError && (
        <Button type="button" variant="outline" onClick={() => void allocations.refetch()}>
          Retry loading stock sources
        </Button>
      )}
      {allocations.data && (
        <ChargeSources
          org={org}
          data={allocations.data}
          costs={costs}
          edits={editCosts}
          canReturn={!isSaving && costValidationPhase === 'pristine'}
        />
      )}
      {!editCosts.length && <p role="status">Save to remove the last charge, or cancel to keep it.</p>}
      {isMobile ? (
        <div className="space-y-4">
          <h4 className="text-base font-semibold leading-snug text-foreground">Edit cost lines</h4>

          <div
            className={cn(
              'grid gap-2',
              showInventoryShortcut ? 'grid-cols-2' : 'grid-cols-1',
            )}
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 h-auto w-full whitespace-normal px-2 py-2 text-center leading-snug"
              onClick={() => setLaborDialogOpen(true)}
              disabled={isSaving}
            >
              <Clock className="mr-1 inline h-4 w-4 shrink-0 align-text-bottom" aria-hidden />
              Add labor
            </Button>
            {showInventoryShortcut ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11 h-auto w-full whitespace-normal px-2 py-2 text-center leading-snug"
                onClick={() => setShowInventorySelector(true)}
                disabled={isSaving}
              >
                <Package className="mr-1 inline h-4 w-4 shrink-0 align-text-bottom" aria-hidden />
                Add from Inventory
              </Button>
            ) : null}
          </div>

          <Button
            type="button"
            variant="default"
            size="sm"
            className="min-h-11 h-auto w-full"
            onClick={handleAddCost}
            disabled={isSaving}
          >
            <Plus className="mr-2 h-4 w-4 shrink-0" aria-hidden />
            Add cost line
          </Button>

          <WorkOrderCostsEditor
            costs={editCosts}
            onAddCost={handleAddCost}
            newDescriptionRef={focusAddedDescription}
            onRemoveCost={handleRemoveCost}
            onUpdateCost={wrappedUpdateCost}
            hasError={costsHasInlineError}
            suppressMobileChrome
          />

          <div className="sticky bottom-0 z-10 grid grid-cols-2 gap-2 border-t bg-card py-3">
            <Button
              type="button"
              variant="default"
              size="sm"
              className="min-h-11"
              onClick={() => void handleSave()}
              disabled={isSaving || needsStockAction}
            >
              <Check className="mr-2 h-4 w-4 shrink-0" aria-hidden />
              Save
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={handleCancel}
              disabled={isSaving}
            >
              <X className="mr-2 h-4 w-4 shrink-0" aria-hidden />
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="sticky top-0 z-10 mb-4 flex flex-wrap items-center justify-between gap-3 border-b bg-card py-2">
            <h4 className="text-sm font-medium">Edit Cost Items</h4>
            <div className="flex max-w-full flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLaborDialogOpen(true)}
                disabled={isSaving}
              >
                <Clock className="h-4 w-4 mr-1" aria-hidden />
                Add labor
              </Button>
              {showInventoryShortcut && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowInventorySelector(true)}
                  disabled={isSaving}
                >
                  <Package className="h-4 w-4 mr-1" aria-hidden />
                  Add from Inventory
                </Button>
              )}
              <Button type="button" size="sm" onClick={() => void handleSave()} disabled={isSaving || needsStockAction}>
                <Check className="h-4 w-4 mr-1" aria-hidden />
                Save
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={handleCancel} disabled={isSaving}>
                <X className="h-4 w-4 mr-1" aria-hidden />
                Cancel
              </Button>
            </div>
          </div>

          <WorkOrderCostsEditor
            costs={editCosts}
            onAddCost={handleAddCost}
            newDescriptionRef={focusAddedDescription}
            isSaving={isSaving}
            onRemoveCost={handleRemoveCost}
            onUpdateCost={wrappedUpdateCost}
            hasError={costsHasInlineError}
          />
        </>
      )}

      {inventorySelector}

      <LaborCostDialog
        open={laborDialogOpen}
        onOpenChange={(open) => {
          setLaborDialogOpen(open);
          if (!open) resetLaborForm();
        }}
        laborHours={laborHours}
        laborRate={laborRate}
        laborNote={laborNote}
        onLaborHoursChange={setLaborHours}
        onLaborRateChange={setLaborRate}
        onLaborNoteChange={setLaborNote}
        onConfirm={handleConfirmLabor}
        isPending={savingLabor}
      />

      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {unsynced ? 'Cancel pending pick?' : needsReconciliation ? 'Original bin unknown' : 'Restore Inventory?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              Remove <strong>{deleting?.description ?? 'this inventory charge'}</strong>?
              {!!sources?.length && <span className="block">{describeSources(sources)}</span>}
              <span className="block">
                {unsynced ? 'Save to cancel this pending charge on this device.' : needsReconciliation ? (
                  <>Use Reconcile in Receiving to count the parts and remove this charge.</>
                ) : (
                  <>Save to restore {deleting?.quantity ?? costToDelete?.quantity} unit(s) for an entry mistake.
                  Receive physical returns separately for inspection.</>
                )}
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setCostToDelete(null)}>
              Cancel
            </AlertDialogCancel>
            {!needsReconciliation && <AlertDialogAction
              disabled={!unsynced && !!deleting && (allocations.isFetching || allocations.isError)}
              onClick={confirmDelete}
            >
              {unsynced ? 'Remove pending charge' : 'Delete & Restore Inventory'}
            </AlertDialogAction>}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default InlineEditWorkOrderCosts;
