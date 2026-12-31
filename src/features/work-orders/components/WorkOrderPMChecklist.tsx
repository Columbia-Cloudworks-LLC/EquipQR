import { formatItemCount } from '@/features/pm-templates/utils/formatItemCount';
import { usePermissions } from '@/hooks/usePermissions';
import React from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CheckCircle2, Globe, Info, X } from 'lucide-react';
import {
  PM_TEMPLATE_NONE_VALUE,
  useWorkOrderPMChecklist,
  type WorkOrderPMChecklistEquipment,
  type WorkOrderPMChecklistSetValue,
  type WorkOrderPMChecklistValues,
} from '@/features/work-orders/hooks/useWorkOrderPMChecklist';
import type { PMTemplateSummary } from '@/features/pm-templates/services/pmChecklistTemplatesService';

interface PMTemplateSelectorProps {
  label: string;
  requireSelection: boolean;
  isLoading: boolean;
  templates: PMTemplateSummary[];
  selectedValue: string;
  onTemplateChange: (templateId: string) => void;
  showLicenseFooter?: boolean;
  canCreateCustomPMTemplates?: boolean;
  assignedTemplate?: PMTemplateSummary | null;
  equipmentName?: string;
}

const PMTemplateSelector: React.FC<PMTemplateSelectorProps> = ({
  label,
  requireSelection,
  isLoading,
  templates,
  selectedValue,
  onTemplateChange,
  showLicenseFooter = false,
  canCreateCustomPMTemplates = true,
  assignedTemplate,
  equipmentName,
}) => {
  if (isLoading) {
    return (
      <div className="rounded-lg border bg-muted/30 p-3">
        <p role="status" className="text-sm text-muted-foreground">Loading PM templates...</p>
      </div>
    );
  }

  return (
    <Select
      value={requireSelection && selectedValue === PM_TEMPLATE_NONE_VALUE ? '' : selectedValue}
      onValueChange={onTemplateChange}
      disabled={isLoading}
    >
      <SelectTrigger id="pm-template-select" aria-label={label}
        className="h-auto min-h-11 py-2 text-left [&>span]:min-w-0 [&>span]:line-clamp-none">
        <SelectValue placeholder="Choose a template" />
      </SelectTrigger>
      <SelectContent className="w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-2rem)]">
        {!requireSelection && <SelectItem value={PM_TEMPLATE_NONE_VALUE}>None</SelectItem>}
        {templates.map((template) => (
          <SelectItem key={template.id} value={template.id} className="min-h-11 whitespace-normal">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="whitespace-normal wrap-anywhere">{template.name}</span>
              {template.organization_id === null && (
                <div className="flex items-center gap-1">
                  <Globe className="h-3 w-3" />
                  <span className="text-xs text-muted-foreground">(Global)</span>
                </div>
              )}
              {assignedTemplate?.id === template.id && equipmentName && (
                <span className="text-xs text-muted-foreground">(Equipment default)</span>
              )}
            </div>
          </SelectItem>
        ))}
        {showLicenseFooter && !canCreateCustomPMTemplates && templates.some(t => t.organization_id) && (
          <div className="border-t px-2 py-1 text-xs text-muted-foreground">
            Custom templates require user licenses
          </div>
        )}
      </SelectContent>
    </Select>
  );
};

interface WorkOrderPMChecklistProps {
  mode?: 'create' | 'manage' | 'replace';
  values: WorkOrderPMChecklistValues;
  setValue: WorkOrderPMChecklistSetValue;
  selectedEquipment?: WorkOrderPMChecklistEquipment | null;
  allowTemplateOverride?: boolean;
  autoDefaultFromEquipment?: boolean;
  /** Explicit org scope for callers outside SimpleOrganizationProvider (QR scan page). */
  organizationId?: string;
}

export const WorkOrderPMChecklist: React.FC<WorkOrderPMChecklistProps> = ({
  values,
  setValue,
  selectedEquipment,
  mode = 'create',
  allowTemplateOverride = false,
  autoDefaultFromEquipment = false,
  organizationId,
}) => {
  const {
    templates,
    selectedTemplate,
    assignedTemplate,
    isLoading,
    isError,
    refreshTemplates,
    restrictions,
    handleTemplateChange,
    handleClearTemplate,
    selectValue,
  } = useWorkOrderPMChecklist({
    values,
    setValue,
    selectedEquipment,
    allowTemplateOverride,
    autoDefaultFromEquipment,
    organizationId,
  });

  const { hasRole } = usePermissions();
  const canManageTemplates = hasRole(['owner', 'admin']);
  const hasPmSelected = Boolean(values.pmTemplateId);
  const replacing = mode === 'replace';
  const creating = mode === 'create';
  const label = replacing ? 'Replacement template' : creating ? 'PM template (optional)' : 'PM template';

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor="pm-template-select">{label}</Label>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            {isError && templates.length === 0 ? (
              <div role="alert" className="rounded-lg border p-3 text-sm">
                <p>PM templates could not be loaded. {creating ? 'Try again, or create this work order without a checklist.' : 'Try again or cancel to keep the current checklist.'}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => void refreshTemplates()}>
                  Retry templates
                </Button>
              </div>
            ) : templates.length === 0 && !isLoading && !hasPmSelected ? (
              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-sm text-muted-foreground">
                  No PM templates available.{creating && ' You can create this work order without a checklist.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {isError && (
                  <div role="status" className="flex items-center justify-between gap-2 p-2 rounded-md bg-destructive/10 text-destructive text-sm">
                    <span>Failed to refresh latest templates.</span>
                    <Button type="button" size="sm" variant="outline" onClick={() => void refreshTemplates()}>
                      Retry
                    </Button>
                  </div>
                )}
                <PMTemplateSelector
                  label={label}
                  requireSelection={replacing}
                  isLoading={isLoading}
                  templates={templates}
                  selectedValue={selectValue}
                  onTemplateChange={handleTemplateChange}
                  showLicenseFooter
                  canCreateCustomPMTemplates={restrictions.canCreateCustomPMTemplates}
                  assignedTemplate={assignedTemplate}
                  equipmentName={selectedEquipment?.name}
                />
              </div>
            )}
          </div>
          {hasPmSelected && !replacing && (
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Remove PM template"
              onClick={handleClearTemplate}
              className="shrink-0"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
        {creating && !hasPmSelected && !isLoading && !isError && (
          <p className="text-sm text-muted-foreground">No checklist selected. A PM checklist is optional.</p>
        )}
        {canManageTemplates ? (
          <div className="space-y-1 text-sm">
            <a className="text-primary underline underline-offset-4" href="/dashboard/pm-templates" target="_blank" rel="noopener noreferrer">
              Manage PM templates (opens in a new tab)
            </a>
            <p className="text-xs text-muted-foreground">{creating ? 'Your work-order draft stays here. Return to this tab when finished.' : 'Return here and refresh to see new templates.'}</p>
            <Button type="button" variant="outline" size="sm" disabled={isLoading} onClick={() => void refreshTemplates()}>
              Refresh templates
            </Button>
          </div>
        ) : !isLoading && !isError && templates.length === 0 ? (
          <p className="text-xs text-muted-foreground">If you need a checklist, ask your organization owner or admin to add a PM template.</p>
        ) : null}
        {creating && assignedTemplate && selectedEquipment && hasPmSelected && values.pmTemplateId === assignedTemplate.id && (
          <p className="text-xs text-muted-foreground">
            Defaults to the PM template assigned to {selectedEquipment.name}. Choose another template or remove PM if this work order does not need a checklist.
          </p>
        )}
      </div>

      {hasPmSelected && (
        <>
          <Alert>
            <Info className="h-4 w-4" />
            <AlertDescription>
              Complete the checklist before finishing this work order.
            </AlertDescription>
          </Alert>

          {selectedTemplate && (
            <div className="rounded-lg border bg-muted/30 p-3">
              <div className="mb-2 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                <span className="text-sm font-medium">PM Checklist Preview</span>
                <span className="text-xs text-muted-foreground">({formatItemCount(selectedTemplate.itemCount)})</span>
              </div>
              <div className="space-y-1 text-xs text-muted-foreground">
                {selectedTemplate.sections.map((section) => (
                  <div key={section.name}>• {section.name} ({formatItemCount(section.count)})</div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
