import { useState } from 'react';

type AdjustMutation = {
  mutateAsync: (args: {
    organizationId: string;
    adjustment: { itemId: string; delta: number; reason: string };
  }) => Promise<unknown>;
  isPending: boolean;
};

type UseInventoryItemAdjustQuantityParams = {
  organizationId?: string;
  itemId?: string;
  initial?: string | null;
  adjustMutation: AdjustMutation;
};

export function useInventoryItemAdjustQuantity({
  organizationId,
  itemId,
  adjustMutation,
  initial,
}: UseInventoryItemAdjustQuantityParams) {
  const [showAdjustDialog, setShowAdjustDialog] = useState(initial === 'stock' || initial === 'pick' || initial === 'found');
  const [mode, setMode] = useState<'found' | 'pick' | undefined>(
    initial === 'pick' || initial === 'found' ? initial : undefined
  );
  const [showAddInput, setShowAddInput] = useState(false);
  const [showSubtractInput, setShowSubtractInput] = useState(false);
  const [adjustmentAmount, setAdjustmentAmount] = useState('1');
  const [adjustReason, setAdjustReason] = useState('');

  const resetAdjustDialog = () => {
    setShowAddInput(false);
    setShowSubtractInput(false);
    setAdjustmentAmount('1');
    setAdjustReason('');
  };

  const handleAdjustOpenChange = (open: boolean) => {
    setShowAdjustDialog(open);
    if (!open) {
      setMode(undefined);
      resetAdjustDialog();
    }
  };

  const handleAdjustQuantity = async (delta: number) => {
    if (!organizationId || !itemId || delta === 0) return;
    try {
      await adjustMutation.mutateAsync({
        organizationId,
        adjustment: {
          itemId,
          delta,
          reason: adjustReason || 'Manual adjustment',
        },
      });
      setShowAdjustDialog(false);
      resetAdjustDialog();
    } catch {
      // Error handled in mutation
    }
  };

  const handleQuickAdd = () => handleAdjustQuantity(1);
  const handleQuickTake = () => handleAdjustQuantity(-1);

  const handleShowAddMore = () => {
    setShowAddInput(true);
    setShowSubtractInput(false);
    setAdjustmentAmount('1');
  };

  const handleShowTakeMore = () => {
    setShowSubtractInput(true);
    setShowAddInput(false);
    setAdjustmentAmount('1');
  };

  const handleCancelInput = () => {
    setShowAddInput(false);
    setShowSubtractInput(false);
    setAdjustmentAmount('1');
  };

  const handleSubmitMore = () => {
    const amount = Number(adjustmentAmount);
    if (!Number.isSafeInteger(amount) || amount <= 0) return;
    const delta = showAddInput ? amount : -amount;
    handleAdjustQuantity(delta);
  };

  return {
    initial: mode,
    showAdjustDialog,
    setShowAdjustDialog,
    showAddInput,
    showSubtractInput,
    adjustmentAmount,
    setAdjustmentAmount,
    adjustReason,
    setAdjustReason,
    handleAdjustOpenChange,
    handleQuickAdd,
    handleQuickTake,
    handleShowAddMore,
    handleShowTakeMore,
    handleCancelInput,
    handleSubmitMore,
    adjustMutationPending: adjustMutation.isPending,
  };
}
