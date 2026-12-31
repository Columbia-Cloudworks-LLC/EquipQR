import { lazy, Suspense } from 'react';
import { handleKeyboardActivation } from '@/components/a11y/keyboard';
import { Search, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { SelectedEquipmentBadgeList } from '@/components/common/SelectedEquipmentBadgeList';
import { InventoryEquipmentPickerRow, equipmentLabel, matchingEquipment, type InventoryEquipmentPickerItem } from '@/features/inventory/components/InventoryEquipmentPickerRow';
import InventoryQRCodeDisplay from '@/features/inventory/components/InventoryQRCodeDisplay';
import { LoadError } from '@/components/common/LoadError';
import { InventoryItemAdjustQuantityDialog } from '@/features/inventory/pages/components/InventoryItemAdjustQuantityDialog';
import type { PartAlternateGroup, PartCompatibilityRuleFormData } from '@/features/inventory/types/inventory';
import type { InventoryItem } from '@/features/inventory/types/inventory';
const CompatibilityRulesEditor = lazy(() =>
  import('@/features/inventory/components/CompatibilityRulesEditor').then((module) => ({
    default: module.CompatibilityRulesEditor,
  })),
);

type EquipmentSummary = InventoryEquipmentPickerItem;

type InventoryItemDetailDialogsProps = {
  item: InventoryItem;
  itemId: string;
  transactionCount?: number;
  retryHistory?: () => void;
  deleting: boolean;
  isMobile: boolean;
  equipmentPending: boolean;
  retryEquipment?: () => void;
  groupsPending: boolean;
  retryGroups?: () => void;
  showDeleteConfirmation: boolean;
  setShowDeleteConfirmation: (open: boolean) => void;
  showDeleteDialog: boolean;
  setShowDeleteDialog: (open: boolean) => void;
  showQRCode: boolean;
  setShowQRCode: (open: boolean) => void;
  adjustQuantity: {
    showAdjustDialog: boolean;
    initial?: 'found'|'pick';
    handleAdjustOpenChange: (open: boolean) => void;
    showAddInput: boolean;
    showSubtractInput: boolean;
    adjustmentAmount: string;
    setAdjustmentAmount: (value: string) => void;
    adjustReason: string;
    setAdjustReason: (value: string) => void;
    handleQuickAdd: () => void;
    handleQuickTake: () => void;
    handleShowAddMore: () => void;
    handleShowTakeMore: () => void;
    handleCancelInput: () => void;
    handleSubmitMore: () => void;
    adjustMutationPending: boolean;
  };
  equipmentDialog: {
    showAddEquipmentDialog: boolean;
    setShowAddEquipmentDialog: (open: boolean) => void;
    equipmentSearch: string;
    setEquipmentSearch: (value: string) => void;
    selectedEquipmentIds: string[];
    handleSaveEquipmentCompatibility: () => Promise<void>;
    handleEquipmentToggle: (equipmentId: string, checked: boolean) => void;
    bulkLinkPending: boolean;
  };
  allEquipment: EquipmentSummary[];
  showEditRules: boolean;
  setShowEditRules: (open: boolean) => void;
  editingRules: PartCompatibilityRuleFormData[];
  setEditingRules: (rules: PartCompatibilityRuleFormData[]) => void;
  bulkSetRulesPending: boolean;
  onSaveCompatibilityRules: () => Promise<void>;
  alternateGroups: {
    showCreateGroupDialog: boolean;
    setShowCreateGroupDialog: (open: boolean) => void;
    showAddToGroupDialog: boolean;
    setShowAddToGroupDialog: (open: boolean) => void;
    newGroupName: string;
    setNewGroupName: (value: string) => void;
    selectedGroupId: string | null;
    setSelectedGroupId: (value: string | null) => void;
    groupSearch: string;
    setGroupSearch: (value: string) => void;
    filteredGroups: PartAlternateGroup[];
    availableGroupsCount: number;
    handleCreateGroupWithItem: () => Promise<void>;
    handleAddToGroup: () => Promise<void>;
    createGroupPending: boolean;
    addToGroupPending: boolean;
  };
  onDelete: () => Promise<void>;
};

export function InventoryItemDetailDialogs({
  item,
  itemId,
  transactionCount,
  isMobile,
  retryHistory,
  deleting,
  equipmentPending,
  retryEquipment,
  groupsPending,
  retryGroups,
  showDeleteConfirmation,
  setShowDeleteConfirmation,
  showDeleteDialog,
  setShowDeleteDialog,
  showQRCode,
  setShowQRCode,
  adjustQuantity,
  equipmentDialog,
  allEquipment,
  showEditRules,
  setShowEditRules,
  editingRules,
  setEditingRules,
  bulkSetRulesPending,
  onSaveCompatibilityRules,
  alternateGroups,
  onDelete,
}: InventoryItemDetailDialogsProps) {
  const outlineSecondaryClass = isMobile ? 'border-2 border-input bg-muted/25 hover:bg-muted/40' : '';
  const partLabel = item.sku ? [item.name, 'SKU ' + item.sku].join(' · ') : item.name;
  const filteredEquipment = matchingEquipment(allEquipment, equipmentDialog.equipmentSearch);

  return (
    <>
      <Dialog open={showDeleteConfirmation} onOpenChange={setShowDeleteConfirmation}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Inventory Item</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              Are you sure you want to delete "{partLabel}"? This will permanently delete the item and all its transaction history. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowDeleteConfirmation(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setShowDeleteConfirmation(false);
                setShowDeleteDialog(true);
              }}
            >
              Continue
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Final Confirmation</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              This will permanently delete "{partLabel}" and {transactionCount == null ? 'its entire transaction history' : `all ${transactionCount} transaction record${transactionCount !== 1 ? 's' : ''}`}. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {retryHistory ? <LoadError label="transaction history" retry={retryHistory} /> :
            transactionCount == null && <p role="status">Checking transaction count…</p>}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setShowDeleteDialog(false);
                setShowDeleteConfirmation(false);
              }}
            >
              Cancel
            </Button>
            <Button variant="destructive" disabled={transactionCount == null || deleting} onClick={() => void onDelete()}>
              Delete Permanently
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <InventoryQRCodeDisplay
        open={showQRCode}
        onClose={() => setShowQRCode(false)}
        itemId={itemId}
        itemName={item.name}
        sku={item.sku}
      />

      <InventoryItemAdjustQuantityDialog
        itemName={item.name}
        sku={item.sku}
        org={item.organization_id}
        itemId={itemId}
        isMobile={isMobile}
        initial={adjustQuantity.initial}
        open={adjustQuantity.showAdjustDialog}
        onOpenChange={adjustQuantity.handleAdjustOpenChange}
        currentQuantity={item.quantity_on_hand}
        showAddInput={adjustQuantity.showAddInput}
        showSubtractInput={adjustQuantity.showSubtractInput}
        adjustmentAmount={adjustQuantity.adjustmentAmount}
        adjustReason={adjustQuantity.adjustReason}
        isPending={adjustQuantity.adjustMutationPending}
        outlineSecondaryClass={outlineSecondaryClass}
        onAdjustmentAmountChange={adjustQuantity.setAdjustmentAmount}
        onAdjustReasonChange={adjustQuantity.setAdjustReason}
        onQuickAdd={adjustQuantity.handleQuickAdd}
        onQuickTake={adjustQuantity.handleQuickTake}
        onShowAddMore={adjustQuantity.handleShowAddMore}
        onShowTakeMore={adjustQuantity.handleShowTakeMore}
        onCancelInput={adjustQuantity.handleCancelInput}
        onSubmitMore={adjustQuantity.handleSubmitMore}
      />

      <Dialog open={equipmentDialog.showAddEquipmentDialog} onOpenChange={equipmentDialog.setShowAddEquipmentDialog}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col overflow-hidden max-sm:p-4">
          <DialogHeader>
            <DialogTitle className="pr-6">Manage Compatible Equipment</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              Select equipment compatible with {partLabel}.
            </DialogDescription>
          </DialogHeader>
          <div className="-mx-1 min-h-0 space-y-4 overflow-y-auto overscroll-contain p-1">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
              <Input
                aria-label="Search equipment"
                placeholder="Search equipment..."
                value={equipmentDialog.equipmentSearch}
                onChange={(e) => equipmentDialog.setEquipmentSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <div className="border rounded-md p-2 space-y-2 max-h-96 overflow-y-auto">
              {retryEquipment ? <LoadError label="equipment" retry={retryEquipment} /> : equipmentPending ? (
                <p role="status">Loading equipment…</p>
              ) : filteredEquipment.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">
                  {allEquipment.length === 0
                    ? 'No equipment available'
                    : 'No equipment found matching your search'}
                </p>
              ) : (
                filteredEquipment.map((equipment) => (
                  <InventoryEquipmentPickerRow
                    key={equipment.id}
                    equipment={equipment}
                    isSelected={equipmentDialog.selectedEquipmentIds.includes(equipment.id)}
                    onToggle={equipmentDialog.handleEquipmentToggle}
                    selectedBadgeLabel="Selected"
                  />
                ))
              )}
            </div>
            <SelectedEquipmentBadgeList
              selectedEquipmentIds={equipmentDialog.selectedEquipmentIds}
              allEquipment={allEquipment.map(equipmentLabel)}
              onRemove={(id) => equipmentDialog.handleEquipmentToggle(id, false)}
              removeControl="button"
            />
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t pt-3">
            <span role="status" className="mr-auto text-sm tabular-nums text-muted-foreground">
              {equipmentDialog.selectedEquipmentIds.length} selected
            </span>
            <Button variant="outline" onClick={() => equipmentDialog.setShowAddEquipmentDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => void equipmentDialog.handleSaveEquipmentCompatibility()}
              disabled={equipmentDialog.bulkLinkPending || equipmentPending || !!retryEquipment}
            >
              {equipmentDialog.bulkLinkPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showEditRules} onOpenChange={setShowEditRules}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col overflow-hidden max-sm:p-4">
          <DialogHeader>
            <DialogTitle className="pr-6">Edit Compatibility Rules</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              Match {partLabel} to equipment by manufacturer and model.
            </DialogDescription>
          </DialogHeader>
          <div className="-mx-1 min-h-0 space-y-4 overflow-y-auto overscroll-contain px-1 pb-1">
            {showEditRules && (
              <Suspense fallback={<Skeleton className="h-32 w-full" />}>
                <CompatibilityRulesEditor
                  rules={editingRules}
                  onChange={setEditingRules}
                  disabled={bulkSetRulesPending}
                />
              </Suspense>
            )}
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t pt-3">
            <Button variant="outline" onClick={() => setShowEditRules(false)} disabled={bulkSetRulesPending}>
              Cancel
            </Button>
            <Button onClick={() => void onSaveCompatibilityRules()} disabled={bulkSetRulesPending}>
              {bulkSetRulesPending ? 'Saving...' : 'Save Rules'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={alternateGroups.showCreateGroupDialog} onOpenChange={alternateGroups.setShowCreateGroupDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Create Alternate Group</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              Start a group with {partLabel}. You can add more parts later.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="group-name">
                Group Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="group-name"
                placeholder="e.g., Oil Filter - CAT D6T Compatible"
                value={alternateGroups.newGroupName}
                onChange={(e) => alternateGroups.setNewGroupName(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                A descriptive name for this group of interchangeable parts.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  alternateGroups.setShowCreateGroupDialog(false);
                  alternateGroups.setNewGroupName('');
                }}
                disabled={alternateGroups.createGroupPending || alternateGroups.addToGroupPending}
              >
                Cancel
              </Button>
              <Button
                onClick={() => void alternateGroups.handleCreateGroupWithItem()}
                disabled={
                  !alternateGroups.newGroupName.trim() ||
                  alternateGroups.createGroupPending ||
                  alternateGroups.addToGroupPending
                }
              >
                {alternateGroups.createGroupPending || alternateGroups.addToGroupPending
                  ? 'Creating...'
                  : 'Create Group'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={alternateGroups.showAddToGroupDialog} onOpenChange={alternateGroups.setShowAddToGroupDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add to Alternate Group</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              Choose a group for {partLabel}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
              <Input
                placeholder="Search groups..."
                value={alternateGroups.groupSearch}
                onChange={(e) => alternateGroups.setGroupSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <div className="max-h-60 overflow-y-auto border rounded-md p-2 space-y-1">
              {retryGroups ? <LoadError label="alternate groups" retry={retryGroups} /> : groupsPending ? (
                <p role="status">Loading groups…</p>
              ) : alternateGroups.filteredGroups.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  {alternateGroups.availableGroupsCount === 0
                    ? 'No available groups. Create a new one instead.'
                    : 'No groups found matching your search'}
                </p>
              ) : (
                alternateGroups.filteredGroups.map((group) => (
                  <div
                    key={group.id}
                    role="button"
                    tabIndex={0}
                    className={`p-3 rounded cursor-pointer hover:bg-muted/50 ${
                      alternateGroups.selectedGroupId === group.id
                        ? 'bg-primary/10 border border-primary'
                        : 'border border-transparent'
                    }`}
                    onClick={() => alternateGroups.setSelectedGroupId(group.id)}
                    onKeyDown={(e) =>
                      handleKeyboardActivation(e, () => alternateGroups.setSelectedGroupId(group.id))
                    }
                  >
                    <div className="flex items-center gap-2">
                      <p className="font-medium">{group.name}</p>
                      {group.status === 'verified' && (
                        <Badge className="bg-success text-xs">
                          <CheckCircle2 className="h-3 w-3 mr-1" />
                          Verified
                        </Badge>
                      )}
                    </div>
                    {group.description && (
                      <p className="text-sm text-muted-foreground mt-1 line-clamp-2">
                        {group.description}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  alternateGroups.setShowAddToGroupDialog(false);
                  alternateGroups.setSelectedGroupId(null);
                  alternateGroups.setGroupSearch('');
                }}
                disabled={alternateGroups.addToGroupPending}
              >
                Cancel
              </Button>
              {!groupsPending && !retryGroups && alternateGroups.availableGroupsCount === 0 ? (
                <Button onClick={() => {
                  alternateGroups.setShowAddToGroupDialog(false);
                  alternateGroups.setGroupSearch('');
                  alternateGroups.setSelectedGroupId(null);
                  alternateGroups.setShowCreateGroupDialog(true);
                }}>
                  Create group
                </Button>
              ) : (
              <Button
                onClick={() => void alternateGroups.handleAddToGroup()}
                disabled={groupsPending || !!retryGroups || !alternateGroups.selectedGroupId || alternateGroups.addToGroupPending}
              >
                {alternateGroups.addToGroupPending ? 'Adding...' : 'Add to Group'}
              </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
