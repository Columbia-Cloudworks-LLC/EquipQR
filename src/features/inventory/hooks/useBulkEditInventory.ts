import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';

import { useOrganization } from '@/contexts/OrganizationContext';
import { inventory as inventoryKeys } from '@/lib/queryKeys';
import { usePermissions } from '@/hooks/usePermissions';
import {
  bulkEditMutationOnError,
  useBulkEditCommitResult,
  type BulkEditCommitHookResult,
} from '@/hooks/useBulkEditCommitResult';
import { useBulkEditRowState } from '@/hooks/useBulkEditRowState';
import { beginSubmission } from '@/utils/replayKey';
import { supabase } from '@/integrations/supabase/client';
import type { InventoryItem } from '@/features/inventory/types/inventory';

// ============================================
// Types
// ============================================

/** Editable scalar fields exposed by the bulk grid. */
export type BulkEditableField =
  | 'name'
  | 'sku'
  | 'external_id'
  | 'location'
  | 'quantity_on_hand'
  | 'low_stock_threshold'
  | 'default_unit_cost';

/** Per-row, per-field delta. Only fields the user actually changed are present. */
export type InventoryRowDelta = Partial<Pick<InventoryItem, BulkEditableField>>;

export type UseBulkEditInventoryResult = BulkEditCommitHookResult<
  InventoryItem,
  InventoryRowDelta
>;

// ============================================
// Validation schema for bulk-editable scalar fields
// Defined independently to avoid the `.refine()` wrapper on inventoryItemFormSchema
// ============================================

const bulkEditSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255).optional(),
  sku: z.string().max(100).nullable().optional(),
  external_id: z.string().max(100).nullable().optional(),
  location: z.string().max(255).nullable().optional(),
  quantity_on_hand: z.number().int().min(-10000).optional(),
  low_stock_threshold: z.number().int().min(0).optional(),
  default_unit_cost: z.number().min(0).max(999999.99).nullable().optional(),
}).partial();

type BulkEditSchemaInput = z.infer<typeof bulkEditSchema>;

// ============================================
// Hook
// ============================================

export const useBulkEditInventory = (
  initialRows: InventoryItem[],
  options: { canCommit?: boolean } = {}
): UseBulkEditInventoryResult => {
  const { currentOrganization } = useOrganization();
  const { canManageInventory } = usePermissions();
  const queryClient = useQueryClient();

  const rowState = useBulkEditRowState<InventoryItem, InventoryRowDelta>(initialRows);
  const { dirtyRows, clearSucceededDirtyFields } = rowState;

  const commitMutation = useMutation({
    mutationFn: async () => {
      const orgId = currentOrganization?.id;
      if (!orgId) throw new Error('Organization not selected');
      const canCommit = options.canCommit ?? canManageInventory(false);
      if (!canCommit) {
        throw new Error('You do not have permission to bulk edit inventory');
      }

      const succeeded: string[] = [];
      const failed: Array<{ id: string; error: string }> = [];
      const submittedMetaById = new Map<string, Record<string, unknown>>();
      const submittedQtyById = new Map<string, number>();
      const initialById = new Map(initialRows.map((row) => [row.id, row]));
      for (const [id, delta] of dirtyRows) {
        const parsed = bulkEditSchema.safeParse(delta as BulkEditSchemaInput);
        const initial = initialById.get(id);
        if (!parsed.success || !initial) {
          failed.push({ id, error: parsed.success ? 'Row not found' : parsed.error.issues.map(issue =>
            [issue.path.join('.'), issue.message].filter(Boolean).join(' — ')).join('. ') });
          continue;
        }
        if (Object.entries(parsed.data).every(([field, value]) => initial[field as BulkEditableField] === value)) {
          submittedMetaById.set(id, parsed.data);
          succeeded.push(id);
          continue;
        }
        const submission = beginSubmission(['grid', orgId, id, initial.updated_at, parsed.data]);
        try {
          const { data, error } = await supabase.rpc('save_inventory_grid_row', {
            p_organization_id: orgId, p_item_id: id, p_version: initial.updated_at,
            p_changes: parsed.data, p_request_id: submission.requestId,
          });
          if (error || data == null) throw new Error(error?.message || 'Could not save inventory row');
          submission.acknowledge();
          const { quantity_on_hand, ...meta } = parsed.data;
          submittedMetaById.set(id, meta);
          if (quantity_on_hand !== undefined) submittedQtyById.set(id, quantity_on_hand);
          succeeded.push(id);
        } catch (error) {
          failed.push({ id, error: error instanceof Error ? error.message : 'Update failed' });
        }
      }
      return {
        succeeded,
        failed,
        attempted: dirtyRows.size,
        submittedMetaById,
        submittedQtyById,
      };
    },

    onSuccess: (summary) => {
      const { succeeded, failed, attempted, submittedMetaById, submittedQtyById } = summary;

      if (failed.length === 0) {
        toast.success(`Updated ${succeeded.length} ${succeeded.length === 1 ? 'item' : 'items'}`);
      } else if (succeeded.length === 0) {
        toast.error(`Failed to update ${failed.length} of ${attempted} ${attempted === 1 ? 'item' : 'items'}`);
      } else {
        toast.warning(
          `Updated ${succeeded.length} of ${attempted}; ${failed.length} failed`
        );
      }

      if (succeeded.length > 0) {
        const submittedById = new Map<string, Record<string, unknown>>();
        for (const [id, meta] of submittedMetaById) {
          submittedById.set(id, { ...meta });
        }
        for (const [id, qty] of submittedQtyById) {
          submittedById.set(id, {
            ...(submittedById.get(id) ?? {}),
            quantity_on_hand: qty,
          });
        }
        clearSucceededDirtyFields(succeeded, submittedById);

        const orgId = currentOrganization?.id;
        if (orgId) {
          queryClient.invalidateQueries({ queryKey: inventoryKeys.listPrefix(orgId) });
          queryClient.invalidateQueries({ queryKey: inventoryKeys.metadata(orgId) });
          for (const id of succeeded) {
            queryClient.invalidateQueries({ queryKey: ['inventory-item', orgId, id] });
            queryClient.invalidateQueries({ queryKey: ['inventory-transactions', orgId, id] });
          }
          queryClient.invalidateQueries({ queryKey: inventoryKeys.root });
        }
      }
    },

    onError: bulkEditMutationOnError,
  });

  return useBulkEditCommitResult(rowState, commitMutation);
};
