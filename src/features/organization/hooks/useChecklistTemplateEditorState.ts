import { useUnsavedChanges } from '@/components/settings/useSettingsDraft';
import { useAuth } from '@/hooks/useAuth';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAutoSave } from '@/hooks/useAutoSave';
import { useBrowserStorage } from '@/hooks/useBrowserStorage';
import { PMChecklistItem } from '@/features/pm-templates/services/preventativeMaintenanceService';
import { groupChecklistItemsBySection } from '@/utils/pmChecklistHelpers';
import { useCreatePMTemplate, useUpdatePMTemplate } from '@/features/pm-templates/hooks/usePMTemplates';
import {
  usePMTemplateCompatibilityRules,
  useBulkSetPMTemplateRules,
} from '@/features/pm-templates/hooks/usePMTemplateCompatibility';
import type { PMTemplateCompatibilityRuleFormData } from '@/features/pm-templates/types/pmTemplateCompatibility';
import {
  LARGE_TEMPLATE_THRESHOLD,
  buildIntervalPayload,
  type IntervalPayload,
} from '@/features/organization/components/checklistTemplateEditorUtils';
import type { ChecklistTemplateEditorTemplate } from '@/features/organization/components/checklistTemplateEditorTypes';
import { useChecklistItemMutations } from '@/features/organization/hooks/useChecklistItemMutations';
import { useChecklistSectionNavigation } from '@/features/organization/hooks/useChecklistSectionNavigation';
import { useChecklistSectionManagement } from '@/features/organization/hooks/useChecklistSectionManagement';
import { useOrganization } from '@/contexts/OrganizationContext';
import { pmIntervalPolicyService, policyRowToFormState } from '@/features/pm-templates/services/pmIntervalPolicyService';

type UseChecklistTemplateEditorStateArgs = {
  template?: ChecklistTemplateEditorTemplate | null;
  onSave: (templateId?: string) => void;
  onCancel: () => void;
};

export function useChecklistTemplateEditorState({
  template,
  onSave,
  onCancel,
}: UseChecklistTemplateEditorStateArgs) {
  const [templateName, setTemplateName] = useState(template?.name || '');
  const [templateDescription, setTemplateDescription] = useState(template?.description || '');
  const [checklistItems, setChecklistItems] = useState<PMChecklistItem[]>(template?.template_data || []);
  const [intervalValue, setIntervalValue] = useState<number | null>(template?.interval_value ?? null);
  const [intervalType, setIntervalType] = useState<'days' | 'hours'>(template?.interval_type ?? 'days');
  const [intervalEnabled, setIntervalEnabled] = useState(template?.interval_value != null);
  const [previewMode, setPreviewMode] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(!template?.id);
  const [intervalError, setIntervalError] = useState<string | null>(null);

  const newItemIdRef = useRef<string | null>(null);

  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const createMutation = useCreatePMTemplate();
  const saving = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const pendingPolicy = useRef<{ organizationId: string; id: string; savedDraft: string } | null>(null);
  useEffect(() => {
    pendingPolicy.current = null;
  }, [currentOrganization?.id, template?.id]);
  const updateMutation = useUpdatePMTemplate();

  const syncTemplateIntervalPolicy = useCallback(
    async (templateId: string, intervalPayload: IntervalPayload) => {
      if (!currentOrganization?.id) return;

      const form =
        intervalPayload.interval_value && intervalPayload.interval_type
          ? {
              mode: 'custom' as const,
              intervalValue: intervalPayload.interval_value,
              intervalType: intervalPayload.interval_type,
            }
          : policyRowToFormState(null);

      await pmIntervalPolicyService.upsertPolicy(
        currentOrganization.id,
        { scopeType: 'template', templateId },
        form
      );
    },
    [currentOrganization?.id]
  );

  const { data: savedRules = [], isLoading: isLoadingRules } = usePMTemplateCompatibilityRules(
    template?.id,
    { enabled: !!template?.id }
  );
  const bulkSetRules = useBulkSetPMTemplateRules();
  const [editedRules, setEditedRules] = useState<PMTemplateCompatibilityRuleFormData[]>([]);
  const [hasRulesChanges, setHasRulesChanges] = useState(false);

  const savedRulesSignature = useMemo(
    () =>
      JSON.stringify(
        savedRules.map((rule) => ({ manufacturer: rule.manufacturer, model: rule.model }))
      ),
    [savedRules]
  );

  useEffect(() => {
    if (isLoadingRules || hasRulesChanges) return;

    if (savedRules.length > 0) {
      setEditedRules(
        savedRules.map((rule) => ({ manufacturer: rule.manufacturer, model: rule.model }))
      );
      setHasRulesChanges(false);
      return;
    }

    if (template?.id) {
      setEditedRules((prev) => (prev.length === 0 ? prev : []));
      setHasRulesChanges((prev) => (prev ? false : prev));
    }
  }, [savedRulesSignature, savedRules, isLoadingRules, template?.id, hasRulesChanges]);

  const handleRulesChange = useCallback((newRules: PMTemplateCompatibilityRuleFormData[]) => {
    setEditedRules(newRules);
    setHasRulesChanges(true);
  }, []);

  const handleSaveRules = useCallback(async () => {
    if (!template?.id) return;
    await bulkSetRules.mutateAsync({ templateId: template.id, rules: editedRules });
    setHasRulesChanges(false);
  }, [template?.id, bulkSetRules, editedRules]);

  const groupedItems = useMemo(() => groupChecklistItemsBySection(checklistItems), [checklistItems]);
  const sections = useMemo(() => Object.keys(groupedItems), [groupedItems]);
  const totalItemCount = checklistItems.length;
  const isLargeTemplate = totalItemCount >= LARGE_TEMPLATE_THRESHOLD;

  const sectionNavigation = useChecklistSectionNavigation(sections);
  const {
    applyTemplateSectionState,
    expandSection,
    renameSectionInNavigation,
    removeSectionFromNavigation,
  } = sectionNavigation;

  useEffect(() => {
    if (!template) return;
    setTemplateName(template.name);
    setTemplateDescription(template.description || '');
    setChecklistItems(template.template_data);
    setIntervalValue(template.interval_value ?? null);
    setIntervalType(template.interval_type ?? 'days');
    setIntervalEnabled(template.interval_value != null);
    applyTemplateSectionState(template.template_data);
    setSettingsOpen(template.template_data.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync keyed on template id only
  }, [template?.id]);

  const sectionManagement = useChecklistSectionManagement({
    sections,
    checklistItems,
    setChecklistItems,
    setHasUnsavedChanges,
    newItemIdRef,
    expandSection,
    renameSectionInNavigation,
    removeSectionFromNavigation,
  });

  const itemMutations = useChecklistItemMutations({
    setChecklistItems,
    setHasUnsavedChanges,
    newItemIdRef,
  });

  const storageKey = `pm-template-editor-${user?.id}-${currentOrganization?.id}-${template?.id ?? 'new'}`;
  const [draftClosed, setDraftClosed] = useState(false);
  const draftEnabled = !!user?.id && !!currentOrganization?.id && !template?.id && !draftClosed;
  const { loadFromStorage, clearStorage } = useBrowserStorage({
    key: storageKey,
    data: { templateName, templateDescription, checklistItems, intervalValue, intervalType, intervalEnabled },
    enabled: draftEnabled,
  });

  const saveTemplate = useCallback(async (): Promise<string | undefined> => {
    if (!templateName.trim()) {
      alert('Template name is required');
      return undefined;
    }

    if (checklistItems.length === 0) {
      alert('Template must have at least one item');
      return undefined;
    }

    if (sections.length === 0) {
      alert('Template must have at least one section');
      return undefined;
    }

    if (intervalEnabled && (!intervalValue || intervalValue < 1 || !Number.isSafeInteger(intervalValue))) {
      setIntervalError('Enter a value of 1 or greater');
      return undefined;
    }
    setIntervalError(null);

    const intervalPayload = buildIntervalPayload(intervalEnabled, intervalValue, intervalType);

    const organizationId = currentOrganization?.id;
    if (!organizationId || saving.current || bulkSetRules.isPending) return undefined;
    saving.current = true;
    setIsSaving(true);
    const draft = {
      name: templateName,
      description: templateDescription,
      template_data: checklistItems,
      ...intervalPayload,
    };
    try {
      const pending = pendingPolicy.current?.organizationId === organizationId ? pendingPolicy.current : null;
      let id = template?.id ?? pending?.id;
      const savedDraft = JSON.stringify(draft);
      if (!id) {
        const created = await createMutation.mutateAsync(draft);
        id = created.id;
      } else if (template || pending?.savedDraft !== savedDraft) {
        await updateMutation.mutateAsync({ templateId: id, updates: draft });
      }

      // A successful insert owns the name even if the policy request fails.
      // Resume it by ID, updating the row only if the draft has changed.
      if (!template) pendingPolicy.current = { organizationId, id, savedDraft };
      await syncTemplateIntervalPolicy(id, intervalPayload);
      if (hasRulesChanges && template?.id) await handleSaveRules();
      pendingPolicy.current = null;
      clearStorage();
      setDraftClosed(true);
      setHasUnsavedChanges(false);
      onSave(id);
      return id;
    } catch (error) {
      if (pendingPolicy.current) {
        toast.error('Your template was created. Save again to finish syncing your changes.');
      }
      console.error('Failed to save template:', error);
      return undefined;
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  }, [
    templateName,
    templateDescription,
    checklistItems,
    sections.length,
    intervalEnabled,
    intervalValue,
    intervalType,
    template,
    updateMutation,
    createMutation,
    currentOrganization?.id,
    hasRulesChanges,
    handleSaveRules,
    bulkSetRules.isPending,
    clearStorage,
    onSave,
    syncTemplateIntervalPolicy,
  ]);

  const hasLoadedDraftRef = useRef(false);

  useEffect(() => {
    if (!draftEnabled || hasLoadedDraftRef.current) return;

    const draft = loadFromStorage();

    if (!draft) {
      hasLoadedDraftRef.current = true;
      return;
    }

    setHasUnsavedChanges(true);
    if (draft.templateName !== undefined) setTemplateName(draft.templateName);
    if (draft.templateDescription !== undefined) setTemplateDescription(draft.templateDescription);
    if (draft.checklistItems && Array.isArray(draft.checklistItems)) {
      setChecklistItems(draft.checklistItems);
    }
    if (draft.intervalValue !== undefined) setIntervalValue(draft.intervalValue);
    if (draft.intervalType !== undefined) setIntervalType(draft.intervalType);
    if (draft.intervalEnabled !== undefined) setIntervalEnabled(draft.intervalEnabled);

    hasLoadedDraftRef.current = true;
  }, [draftEnabled, loadFromStorage]);

  const isExisting = !!template?.id;
  const handleAutoSave = useCallback(async (isCurrent: () => boolean) => {
    if (!isExisting) return;
    const intervalPayload = buildIntervalPayload(intervalEnabled, intervalValue, intervalType);
    await updateMutation.mutateAsync({
      templateId: template!.id,
      updates: {
        name: templateName,
        description: templateDescription,
        template_data: checklistItems,
        ...intervalPayload,
      },
    });
    await syncTemplateIntervalPolicy(template!.id, intervalPayload);
    if (!isCurrent()) return;
    setHasUnsavedChanges(false);
    clearStorage();
  }, [
    isExisting,
    template,
    templateName,
    templateDescription,
    checklistItems,
    intervalEnabled,
    intervalValue,
    intervalType,
    updateMutation,
    clearStorage,
    syncTemplateIntervalPolicy,
  ]);

  const { triggerAutoSave, cancelAutoSave, status: autoSaveInternalStatus, lastSaved } = useAutoSave({
    onSave: handleAutoSave,
    scopeKey: storageKey,
    textDelay: 1500,
    selectionDelay: 500,
    enabled: isExisting,
  });

  const handleSave = useCallback(async () => {
    const pending = cancelAutoSave();
    if (pending) await pending;
    return saveTemplate();
  }, [cancelAutoSave, saveTemplate]);

  const autoSaveStatus: 'saving' | 'saved' | 'error' | 'offline' =
    autoSaveInternalStatus === 'saving' ? 'saving' : autoSaveInternalStatus === 'error' ? 'error' : 'saved';

  useUnsavedChanges(hasUnsavedChanges || hasRulesChanges);

  const handleCancel = useCallback(() => {
    if (hasUnsavedChanges || hasRulesChanges) {
      const confirmed = window.confirm('You have unsaved changes. Are you sure you want to leave?');
      if (!confirmed) return;
    }
    if (!template?.id) {
      setDraftClosed(true);
      clearStorage();
    }
    void cancelAutoSave();
    onCancel();
  }, [hasUnsavedChanges, hasRulesChanges, template?.id, clearStorage, onCancel, cancelAutoSave]);

  const isLoading = isSaving || createMutation.isPending || updateMutation.isPending;

  const onNameChange = useCallback(
    (value: string) => {
      setTemplateName(value);
      setHasUnsavedChanges(true);
      triggerAutoSave('text');
    },
    [triggerAutoSave]
  );

  const onDescriptionChange = useCallback(
    (value: string) => {
      setTemplateDescription(value);
      setHasUnsavedChanges(true);
      triggerAutoSave('text');
    },
    [triggerAutoSave]
  );

  const onIntervalEnabledChange = useCallback(
    (checked: boolean) => {
      setIntervalEnabled(checked);
      if (!checked) setIntervalValue(null);
      setHasUnsavedChanges(true);
      triggerAutoSave('selection');
    },
    [triggerAutoSave]
  );

  const onIntervalValueChange = useCallback(
    (value: number | null) => {
      setIntervalValue(value);
      setIntervalError(null);
      setHasUnsavedChanges(true);
      triggerAutoSave('text');
    },
    [triggerAutoSave]
  );

  const onIntervalTypeChange = useCallback(
    (value: 'days' | 'hours') => {
      setIntervalType(value);
      setHasUnsavedChanges(true);
      triggerAutoSave('selection');
    },
    [triggerAutoSave]
  );

  const tocSections = useMemo(
    () => sections.map((name) => ({ name, count: groupedItems[name].length })),
    [sections, groupedItems]
  );

  return {
    template,
    templateName,
    templateDescription,
    checklistItems,
    intervalValue,
    intervalType,
    intervalEnabled,
    intervalError,
    previewMode,
    setPreviewMode,
    hasUnsavedChanges: hasUnsavedChanges || hasRulesChanges,
    settingsOpen,
    setSettingsOpen,
    groupedItems,
    sections,
    totalItemCount,
    isLargeTemplate,
    tocSections,
    newItemIdRef,
    isLoading,
    isLoadingRules,
    editedRules,
    hasRulesChanges,
    bulkSetRules,
    handleRulesChange,
    handleSaveRules,
    handleSave,
    handleCancel,
    onNameChange,
    onDescriptionChange,
    onIntervalEnabledChange,
    onIntervalValueChange,
    onIntervalTypeChange,
    autoSaveStatus,
    lastSaved,
    triggerAutoSave,
    sectionNavigation,
    sectionManagement,
    itemMutations,
  };
}
