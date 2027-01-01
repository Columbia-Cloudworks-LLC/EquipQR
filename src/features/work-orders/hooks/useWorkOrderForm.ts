
import { useEffect, useRef, useMemo, useCallback } from 'react';
import { useForm, type Path } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { WorkOrder as EnhancedWorkOrder } from '@/features/work-orders/types/workOrder';
import { 
  workOrderFormSchema, 
  getDefaultWorkOrderFormValues,
  type WorkOrderFormData 
} from '@/features/work-orders/schemas/workOrderSchema';
import { hydrateDueFormFields } from '@/features/work-orders/calendar';
import { showErrorToast } from '@/utils/errorHandling';

// Re-export for backward compatibility
export type { WorkOrderFormData };

type WorkOrderFormInput = z.input<typeof workOrderFormSchema>;

/** Adapter interface exposing form state (values, errors, validity) to form components */
interface FormAdapter<T> {
  values: Partial<T>;
  errors: Record<string, string>;
  isValid: boolean;
  isSubmitting: boolean;
  setValue: <K extends keyof T>(field: K, value: T[K]) => void;
  setValues: (values: Partial<T>) => void;
  validate: () => Promise<{ isValid: boolean; errors: Record<string, string> }>;
  validateField: (field: keyof T) => Promise<boolean>;
  reset: () => void;
  handleSubmit: (onSubmit: (values: T) => Promise<void> | void) => Promise<void>;
}

interface UseWorkOrderFormProps {
  workOrder?: EnhancedWorkOrder;
  equipmentId?: string;
  isOpen: boolean;
  initialIsHistorical?: boolean;
  pmData?: { template_id?: string | null } | null;
  prefillDueDate?: string | null;
  prefillHasTime?: boolean;
  /** Create mode only: starting title / description / priority (e.g. PM follow-up). */
  prefillTitle?: string;
  prefillDescription?: string;
  prefillPriority?: WorkOrderFormData['priority'];
}

export const useWorkOrderForm = ({
  workOrder,
  equipmentId,
  isOpen,
  initialIsHistorical = false,
  pmData,
  prefillDueDate,
  prefillHasTime = false,
  prefillTitle,
  prefillDescription,
  prefillPriority,
}: UseWorkOrderFormProps) => {
  const isEditMode = !!workOrder;
  const initializationRef = useRef<{
    lastWorkOrderId?: string;
    lastEquipmentId?: string;
    hasInitialized: boolean;
  }>({ hasInitialized: false });

  const initialValues: Partial<WorkOrderFormData> = useMemo(() => {
    // Get defaults from schema helper
    const defaults = getDefaultWorkOrderFormValues({
      equipmentId,
      isHistorical: initialIsHistorical,
    });
    
    // Override with work order values if editing
    return {
      ...defaults,
      title: workOrder?.title || prefillTitle || defaults.title,
      description: workOrder?.description || prefillDescription || defaults.description,
      equipmentId: workOrder?.equipment_id || equipmentId || defaults.equipmentId,
      priority: workOrder?.priority || prefillPriority || defaults.priority,
      ...hydrateDueFormFields(
        workOrder
          ? {
              dueDate: workOrder.due_date,
              dueDateHasTime: workOrder.due_date_has_time ?? false,
            }
          : {
              dueDate: prefillDueDate,
              dueDateHasTime: prefillHasTime,
            },
      ),
      estimatedHours: workOrder?.estimated_hours ?? defaults.estimatedHours,
      hasPM: workOrder?.has_pm ?? (pmData?.template_id ? true : defaults.hasPM),
      // Set PM template ID from PM data if editing
      pmTemplateId: pmData?.template_id ?? defaults.pmTemplateId,
      // Preserve assignee when editing (snake_case from DB -> camelCase for form)
      assigneeId: workOrder?.assignee_id ?? defaults.assigneeId,
    };
  }, [workOrder, equipmentId, initialIsHistorical, pmData, prefillDueDate, prefillHasTime, prefillTitle, prefillDescription, prefillPriority]);

  // Zod .default() / .transform() make input and output types differ.
  // Pin both so zodResolver matches useForm (see @hookform/resolvers docs).
  const rhf = useForm<
    WorkOrderFormInput,
    unknown,
    WorkOrderFormData
  >({
    resolver: zodResolver(workOrderFormSchema),
    defaultValues: initialValues as WorkOrderFormInput,
    mode: 'onChange',
  });

  const { formState, watch, setValue: rhfSetValue, reset: rhfReset, trigger, getValues, handleSubmit: rhfHandleSubmit } = rhf;

  // Watch all form values for reactivity
  const watchedValues = watch();

  // Convert react-hook-form errors to the flat Record<string, string> format
  const flatErrors = useMemo((): Record<string, string> => {
    const result: Record<string, string> = {};
    for (const [key, error] of Object.entries(formState.errors)) {
      if (error?.message) {
        result[key] = error.message as string;
      }
    }
    return result;
  }, [formState.errors]);

  // Create setValue adapter
  const setValueAdapter = useCallback(<K extends keyof WorkOrderFormData>(
    field: K, 
    value: WorkOrderFormData[K]
  ) => {
    rhfSetValue(
      field as Path<WorkOrderFormInput>,
      value as WorkOrderFormInput[Extract<K, keyof WorkOrderFormInput>],
      { shouldValidate: true, shouldDirty: true },
    );
  }, [rhfSetValue]);

  // Create setValues adapter
  const setValuesAdapter = useCallback((values: Partial<WorkOrderFormData>) => {
    for (const [key, value] of Object.entries(values)) {
      rhfSetValue(
        key as Path<WorkOrderFormInput>,
        value as WorkOrderFormInput[keyof WorkOrderFormInput],
        { shouldValidate: false },
      );
    }
    // Trigger validation once after setting all values
    trigger();
  }, [rhfSetValue, trigger]);

  // Create validate adapter (async to properly await validation)
  const validateAdapter = useCallback(async (): Promise<{ isValid: boolean; errors: Record<string, string> }> => {
    const isValid = await trigger();
    // Use getFieldState to get fresh error state after trigger completes
    // This avoids reading from stale closure-captured formState.errors
    const currentErrors: Record<string, string> = {};
    const fieldNames: (keyof WorkOrderFormData)[] = [
      'title', 'description', 'equipmentId', 'priority', 'dueDate', 'dueDateHasTime',
      'estimatedHours', 'hasPM', 'pmTemplateId', 'assigneeId', 'performerMode', 'performerName',
      'isHistorical', 'status', 'historicalStartDate', 'historicalNotes', 'completedDate',
      'equipmentWorkingHours', 'quickBooksSyncReady'
    ];
    for (const fieldName of fieldNames) {
      const fieldState = rhf.getFieldState(fieldName);
      if (fieldState.error?.message) {
        currentErrors[fieldName] = fieldState.error.message;
      }
    }
    return { isValid, errors: currentErrors };
  }, [trigger, rhf]);

  // Create validateField adapter (async to properly await validation)
  const validateFieldAdapter = useCallback(async (field: keyof WorkOrderFormData): Promise<boolean> => {
    const isValid = await trigger(field);
    return isValid;
  }, [trigger]);

  // Create reset adapter
  const resetAdapter = useCallback(() => {
    rhfReset(initialValues as WorkOrderFormInput);
  }, [rhfReset, initialValues]);

  /**
   * Rapid entry: clear the per-record fields for the next work order while
   * keeping whatever the caller wants carried over (mode, pinned fields).
   */
  const resetForNext = useCallback((carryOver: Partial<WorkOrderFormData>) => {
    rhfReset({
      ...(getDefaultWorkOrderFormValues() as WorkOrderFormInput),
      ...(carryOver as Partial<WorkOrderFormInput>),
    });
  }, [rhfReset]);

  // Create handleSubmit adapter matching the old signature.
  // Delegates to rhf.handleSubmit so that formState.isSubmitting is toggled
  // during submission and RHF's error-focusing behaviour is preserved.
  const handleSubmitAdapter = useCallback(async (
    onSubmit: (values: WorkOrderFormData) => Promise<void> | void
  ) => {
    await rhfHandleSubmit(async (values) => {
      try {
        await onSubmit(values);
      } catch (error) {
        console.error('Form submission error:', error);
        showErrorToast(error, 'Form Submission');
      }
    })();
  }, [rhfHandleSubmit]);

  // Build the form adapter object that matches the old API
  const form: FormAdapter<WorkOrderFormData> = useMemo(() => ({
    values: watchedValues as Partial<WorkOrderFormData>,
    errors: flatErrors,
    isValid: formState.isValid,
    isSubmitting: formState.isSubmitting,
    setValue: setValueAdapter,
    setValues: setValuesAdapter,
    validate: validateAdapter,
    validateField: validateFieldAdapter,
    reset: resetAdapter,
    handleSubmit: handleSubmitAdapter,
  }), [
    watchedValues, 
    flatErrors, 
    formState.isValid, 
    formState.isSubmitting, 
    setValueAdapter, 
    setValuesAdapter, 
    validateAdapter, 
    validateFieldAdapter, 
    resetAdapter, 
    handleSubmitAdapter
  ]);

  // Reset form only when dialog opens for first time or when workOrder/equipment changes
  useEffect(() => {
    if (isOpen) {
      const currentWorkOrderId = workOrder?.id || '';
      const currentEquipmentId = equipmentId || '';
      
      // Only reset if this is a new dialog session or if workOrder/equipment changed
      const shouldReset = !initializationRef.current.hasInitialized ||
                         initializationRef.current.lastWorkOrderId !== currentWorkOrderId ||
                         initializationRef.current.lastEquipmentId !== currentEquipmentId;

      if (shouldReset) {
        const resetValues: Partial<WorkOrderFormData> = {
          title: initialValues.title || '',
          description: initialValues.description || '',
          equipmentId: initialValues.equipmentId || '',
          priority: initialValues.priority || 'medium',
          dueDate: initialValues.dueDate || undefined,
          dueDateHasTime: initialValues.dueDateHasTime ?? false,
          estimatedHours: initialValues.estimatedHours ?? undefined,
          equipmentWorkingHours: undefined,
          quickBooksSyncReady: false,
          hasPM: initialValues.hasPM || false,
          pmTemplateId: initialValues.pmTemplateId || null,
          // Simplified assignment: null = unassigned
          assigneeId: initialValues.assigneeId || null,
          isHistorical: initialValues.isHistorical || false,
          // Historical fields - only set if isHistorical is true
          ...(initialValues.isHistorical ? {
            status: initialValues.status || 'completed',
            historicalStartDate: initialValues.historicalStartDate,
            historicalNotes: initialValues.historicalNotes || '',
            completedDate: initialValues.completedDate,
          } : {})
        };

        rhfReset(resetValues as WorkOrderFormData);
        
        // Update initialization tracking
        initializationRef.current = {
          lastWorkOrderId: currentWorkOrderId,
          lastEquipmentId: currentEquipmentId,
          hasInitialized: true,
        };
      }
    } else {
      // Reset initialization when dialog closes
      initializationRef.current.hasInitialized = false;
    }
  }, [isOpen, workOrder?.id, equipmentId, rhfReset, initialValues]);

  /**
   * Checks if the form has unsaved changes compared to initial values.
   * 
   * Empty value normalization: We intentionally treat undefined, null, and empty string 
   * as equivalent for form state comparison. This is appropriate because:
   * 1. Database optional fields may be null/undefined, but form clears to empty string
   * 2. For "unsaved changes" detection, all empty states mean "no value" semantically
   * 3. Users clearing a field (→ '') should match an initially null/undefined field
   * 
   * @returns true if any field has changed from its initial value
   */
  const checkForUnsavedChanges = useCallback((): boolean => {
    const isEmpty = (value: unknown): boolean => {
      return value === undefined || value === null || value === '';
    };

    // Helper to compare values, treating all "empty" values as equivalent
    const hasChanged = (current: unknown, initial: unknown): boolean => {
      // If both are "empty", no change
      if (isEmpty(current) && isEmpty(initial)) return false;
      // If only one is empty, there's a change
      if (isEmpty(current) !== isEmpty(initial)) return true;
      // Dates are cloned by the form library, so compare the instant, not identity
      if (current instanceof Date && initial instanceof Date) {
        return current.getTime() !== initial.getTime();
      }
      // Otherwise compare directly
      return current !== initial;
    };

    const currentValues = getValues();
    return Object.keys(currentValues).some(key => {
      const currentValue = currentValues[key as keyof WorkOrderFormData];
      const initialValue = initialValues[key as keyof WorkOrderFormData];
      return hasChanged(currentValue, initialValue);
    });
  }, [getValues, initialValues]);

  return {
    form,
    isEditMode,
    initialValues,
    checkForUnsavedChanges,
    resetForNext,
  };
};


