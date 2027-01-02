import React from 'react';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  PM_TEMPLATE_NONE_VALUE,
  useWorkOrderPMChecklist,
  type WorkOrderPMChecklistEquipment,
  type WorkOrderPMChecklistSetValue,
  type WorkOrderPMChecklistValues,
} from '@/features/work-orders/hooks/useWorkOrderPMChecklist';
import type { PMTemplateSummary } from '@/features/pm-templates/services/pmChecklistTemplatesService';

interface WorkOrderPMToggleProps {
  values: WorkOrderPMChecklistValues;
  setValue: WorkOrderPMChecklistSetValue;
  selectedEquipment?: WorkOrderPMChecklistEquipment | null;
  disabled?: boolean;
  allowStandard?: boolean;
  standardSelected?: boolean;
  onStandardChange?: (equipmentId: string | null) => void;
  /** Reports the selected template so the caller can render a preview elsewhere. */
  onSelectedTemplateChange?: (template: PMTemplateSummary | null) => void;
  /**
   * Increment to turn PM on from outside (e.g. the "Preventative Maintenance"
   * title chip). Routed through the same path as the switch so it counts as an
   * explicit choice and survives a later equipment change.
   */
  turnOnSignal?: number;
}

/**
 * Compact "Include PM" switch for the work order dialog's side panel. Turning it
 * on picks the equipment's assigned template when there is one; with no
 * template the user must choose the right checklist for this machine.
 */
export const WorkOrderPMToggle: React.FC<WorkOrderPMToggleProps> = ({
  values,
  setValue,
  selectedEquipment,
  disabled = false,
  allowStandard = true,
  standardSelected = false,
  onStandardChange,
  onSelectedTemplateChange,
  turnOnSignal = 0,
}) => {
  const {
    templates,
    selectedTemplate,
    assignedTemplate,
    isLoading,
    handleTemplateChange,
    handleClearTemplate,
    handleIncludePM,
    isError,
    refreshTemplates,
  } = useWorkOrderPMChecklist({
    values,
    setValue,
    selectedEquipment,
    autoDefaultFromEquipment: true,
  });

  const includePM = Boolean(values.hasPM);

  React.useEffect(() => {
    onSelectedTemplateChange?.(includePM ? selectedTemplate : null);
  }, [includePM, selectedTemplate, onSelectedTemplateChange]);

  React.useEffect(() => {
    onStandardChange?.(null);
  }, [selectedEquipment?.id, onStandardChange]);

  const handleToggle = (checked: boolean) => {
    onStandardChange?.(null);
    if (checked) handleIncludePM();
    else handleClearTemplate();
  };

  const selectTemplate = (templateId: string) => {
    if (!selectedEquipment) return;
    const standard = templateId === PM_TEMPLATE_NONE_VALUE;
    onStandardChange?.(standard ? selectedEquipment.id : null);
    if (standard) {
      handleIncludePM();
      setValue('pmTemplateId', null);
    } else {
      handleTemplateChange(templateId);
    }
  };

  const lastTurnOnSignalRef = React.useRef(turnOnSignal);
  React.useEffect(() => {
    if (turnOnSignal === lastTurnOnSignalRef.current) return;
    lastTurnOnSignalRef.current = turnOnSignal;
    if (!values.hasPM) {
      handleToggle(true);
    }
    // Only the signal should trigger this; the handlers are recreated every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnOnSignal]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="work-order-include-pm" className="cursor-pointer">
          Include PM
        </Label>
        <Switch
          id="work-order-include-pm"
          checked={includePM}
          onCheckedChange={handleToggle}
          disabled={disabled}
        />
      </div>
      {includePM ? (
        <Select
          value={standardSelected ? PM_TEMPLATE_NONE_VALUE : values.pmTemplateId ?? ''}
          onValueChange={selectTemplate}
          disabled={disabled || isLoading || !selectedEquipment}
        >
          <SelectTrigger id="pm-template-select" aria-label="PM template" className="h-9">
            <SelectValue placeholder={!selectedEquipment ? 'Choose equipment first' : isLoading ? 'Loading templates...' : 'Select a PM template...'} />
          </SelectTrigger>
          <SelectContent>
            {allowStandard && <SelectItem value={PM_TEMPLATE_NONE_VALUE}>Standard forklift checklist</SelectItem>}
            {templates.map((template) => (
              <SelectItem key={template.id} value={template.id}>
                {template.name}
                {assignedTemplate?.id === template.id ? ' (equipment default)' : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      {includePM && selectedEquipment && isError && (
        <button type="button" className="text-sm underline" onClick={() => void refreshTemplates()}>
          Retry loading PM templates
        </button>
      )}
      {includePM && selectedEquipment && !isError && !isLoading && !templates.length && (
        <p className="text-sm text-muted-foreground">
          {allowStandard ? 'Use the standard checklist if it fits this machine. ' : 'No saved templates available. '}
          Add a checklist in PM Templates or turn off Include PM.
        </p>
      )}
    </div>
  );
};
