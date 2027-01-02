import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePMTemplate } from '@/features/pm-templates/hooks/usePMTemplates';
import {
  type PMChecklistCondition,
  type PMChecklistItem,
} from '@/features/pm-templates/services/preventativeMaintenanceService';
import { isNegativePMCondition } from '@/utils/pmChecklistHelpers';

/** Each result must come from the sheet, including when filing another job. */
export function buildUnratedChecklist(items: ReadonlyArray<PMChecklistItem>): PMChecklistItem[] {
  return items.map((item) => ({
    id: item.id,
    title: item.title,
    description: item.description,
    section: item.section,
    required: item.required,
    condition: null,
  }));
}

interface UseLogCompletedChecklistArgs {
  /** Only build the checklist while "Include PM" is on in Log Completed mode. */
  enabled: boolean;
  templateId: string | null | undefined;
}

/** Checklist state for a completed inspection transcribed from paper. */
export function useLogCompletedChecklist({ enabled, templateId }: UseLogCompletedChecklistArgs) {
  const templateQuery = usePMTemplate(enabled && templateId ? templateId : '');
  const isLoading = enabled && Boolean(templateId) && templateQuery.isLoading;
  const isError = enabled && Boolean(templateId) && templateQuery.isError;

  const sourceItems = useMemo<ReadonlyArray<PMChecklistItem> | null>(() => {
    if (!enabled) return null;
    if (!templateId) return null;
    const templateData = templateQuery.data?.template_data;
    return Array.isArray(templateData) && templateData.length > 0 ? templateData : null;
  }, [enabled, templateId, templateQuery.data]);

  const [items, setItems] = useState<PMChecklistItem[]>([]);
  // The source `items` were last built from; lags `sourceItems` by one render after a switch.
  const [builtFrom, setBuiltFrom] = useState<ReadonlyArray<PMChecklistItem> | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Rebuild from the source whenever the template (or the toggle) changes.
  useEffect(() => {
    setItems(sourceItems ? buildUnratedChecklist(sourceItems) : []);
    setBuiltFrom(sourceItems);
  }, [sourceItems]);

  const setCondition = useCallback((itemId: string, condition: PMChecklistCondition) => {
    setItems((prev) => prev.map((item) => (item.id === itemId ? { ...item, condition } : item)));
  }, []);

  const setNotes = useCallback((itemId: string, notes: string) => {
    setItems((prev) => prev.map((item) => (item.id === itemId ? { ...item, notes } : item)));
  }, []);

  /** Do not carry results between records. */
  const reset = useCallback(() => {
    setItems(sourceItems ? buildUnratedChecklist(sourceItems) : []);
  }, [sourceItems]);

  const exceptionCount = useMemo(
    () =>
      items.filter(
        (item) =>
          item.condition !== null && item.condition !== undefined && isNegativePMCondition(item.condition),
      ).length,
    [items],
  );

  /** Latest items for the submit handler, without re-creating it on every tap. */
  const getItems = useCallback(() => itemsRef.current, []);

  /**
   * True once the checklist the user picked is in hand. While the template is
   * loading, or after its fetch failed, saving would store a completed PM with
   * the wrong inspection data, so the form must hold the save.
   */
  const isReady = !enabled || (sourceItems !== null && builtFrom === sourceItems && items.length > 0 &&
    items.every(item => item.condition != null));

  return { items, isLoading, isError, isReady, exceptionCount, setCondition, setNotes, reset, getItems };
}
