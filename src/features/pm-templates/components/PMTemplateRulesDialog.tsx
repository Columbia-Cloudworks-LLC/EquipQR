import { LoadError } from '@/components/common/LoadError';
import React, { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Loader2, Save } from 'lucide-react';
import { PMTemplateCompatibilityRulesEditor } from '@/features/pm-templates/components/PMTemplateCompatibilityRulesEditor';
import {
  usePMTemplateCompatibilityRules,
  useBulkSetPMTemplateRules,
} from '@/features/pm-templates/hooks/usePMTemplateCompatibility';
import { usePMRuleDraft } from '@/features/pm-templates/hooks/usePMRuleDraft';

interface PMTemplateRulesDialogProps {
  templateId: string;
  templateName: string;
  open: boolean;
  onClose: () => void;
}

/**
 * Dialog for managing PM template compatibility rules.
 * 
 * Used for quick access to rules management from template cards,
 * especially for global templates where the edit dialog is not available.
 */
export const PMTemplateRulesDialog: React.FC<PMTemplateRulesDialogProps> = ({
  templateId,
  templateName,
  open,
  onClose,
}) => {
  // Fetch existing rules
  const { data: savedRules, isLoading: isLoadingRules, isError, refetch } = usePMTemplateCompatibilityRules(
    templateId,
    { enabled: open }
  );
  const bulkSetRules = useBulkSetPMTemplateRules();

  // Local state for editing
  const { draft, setDraft, editedRules } = usePMRuleDraft(savedRules);
  const hasChanges = draft !== null;
  useEffect(() => { setDraft(null); }, [templateId, open]);

  const handleSave = async () => {
    if (isError || !draft) return;
    try {
      await bulkSetRules.mutateAsync({ templateId, rules: draft });
      setDraft(null);
      onClose();
    } catch {
      // The mutation shows the error. Keep the draft for retry.
    }
  };

  const handleClose = () => {
    if (bulkSetRules.isPending) return;
    if (!hasChanges || window.confirm('Discard unsaved compatibility rules?')) onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && handleClose()}>
      <DialogContent className="max-w-2xl max-h-[calc(100dvh-2rem)] overflow-auto">
        <DialogHeader>
          <DialogTitle>Configure Compatibility Rules</DialogTitle>
          <DialogDescription>
            Set which equipment types the "{templateName}" template applies to.
            These rules are specific to your organization.
          </DialogDescription>
        </DialogHeader>

        {isError ? (
          <LoadError label="compatibility rules" retry={refetch} />
        ) : isLoadingRules ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <PMTemplateCompatibilityRulesEditor
            rules={editedRules}
            onChange={setDraft}
            disabled={bulkSetRules.isPending}
          />
        )}

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={bulkSetRules.isPending}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={bulkSetRules.isPending || isError || !hasChanges}>
            {bulkSetRules.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-2 h-4 w-4" />
            )}
            Save Rules
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
