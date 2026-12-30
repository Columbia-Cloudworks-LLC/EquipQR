import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineQueueOptional } from '@/contexts/OfflineQueueContext';
import { OfflineAwareWorkOrderService } from '@/services/offlineAwareService';
import { useAppToast } from '@/hooks/useAppToast';
import { getErrorMessage } from '@/utils/errorHandling';
import { parseCostDecimal } from '../utils/workOrderCostFormatters';
import type { AddFilledWorkOrderCostInput } from './useWorkOrderCostsState';

/** Manual entries and timed labor share the same offline queue and invoice line. */
export function useLaborEntry(workOrderId: string, onSaved?: (line: AddFilledWorkOrderCostInput) => void, hidePrices = false) {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const { toast } = useAppToast();
  const queryClient = useQueryClient();
  const offlineCtx = useOfflineQueueOptional();
  const saving = useRef(false);
  const lastReview = useRef<number | null>(null);
  const chargeId = useRef<string | null>(null);
  const [savingLabor, setSavingLabor] = useState(false);
  const [laborDialogOpen, setLaborDialogOpen] = useState(false);
  const [laborHours, setLaborHours] = useState('');
  const [laborRate, setLaborRate] = useState('');
  const [laborNote, setLaborNote] = useState('');

  const resetLaborForm = useCallback(() => {
    chargeId.current = null;
    lastReview.current = null;
    setLaborHours('');
    setLaborRate('');
    setLaborNote('');
  }, []);

  function openForTimer(id: string, seconds: number) {
    if (chargeId.current !== id) resetLaborForm();
    if (lastReview.current !== seconds) {
      const hours = Math.round(seconds / 36) / 100;
      setLaborHours(hours > 0 ? hours.toFixed(2) : '');
    }
    chargeId.current = id;
    lastReview.current = seconds;
    setLaborDialogOpen(true);
  }

  async function handleConfirmLabor() {
    const hours = parseCostDecimal(laborHours);
    const rate = hidePrices ? 0 : parseCostDecimal(laborRate);
    if (hours === null || hours <= 0) {
      toast({ title: 'Invalid hours', description: 'Enter positive hours with up to two decimal places.', variant: 'error' });
      return;
    }
    if (rate === null) {
      toast({ title: 'Invalid rate', description: 'Enter a rate of zero or more with up to two decimal places.', variant: 'error' });
      return;
    }
    if (!currentOrganization || !user || saving.current) return;
    const unitPriceCents = Math.round(rate * 100);
    const description = laborNote.trim() ? `Labor - ${laborNote.trim()}` : 'Labor';
    saving.current = true;
    setSavingLabor(true);
    try {
      const costId = chargeId.current ??= crypto.randomUUID();
      const service = new OfflineAwareWorkOrderService(currentOrganization.id, user.id);
      const result = await service.saveCharge({ costId, workOrderId, description, quantity: hours, unitPriceCents });
      if (result.queuedOffline) {
        offlineCtx?.refresh();
        toast({ title: 'Labor saved offline', description: 'Your hours will sync when you reconnect.' });
      } else {
        void queryClient.invalidateQueries({ queryKey: ['work-order-costs', workOrderId] });
        void queryClient.invalidateQueries({ queryKey: ['work-order-costs-subtotal'] });
        toast({ title: 'Labor added' });
      }
      onSaved?.({
        id: costId, work_order_id: workOrderId, description, quantity: hours, unit_price_cents: unitPriceCents,
        inventory_item_id: null, original_quantity: null,
      });
      setLaborDialogOpen(false);
      resetLaborForm();
    } catch (error) {
      toast({ title: 'Cannot save labor', description: getErrorMessage(error), variant: 'error' });
    } finally {
      saving.current = false;
      setSavingLabor(false);
    }
  }

  return {
    laborDialogOpen, setLaborDialogOpen, laborHours, setLaborHours, laborRate, setLaborRate, laborNote,
    setLaborNote, resetLaborForm, handleConfirmLabor, savingLabor, openForTimer,
  };
}
