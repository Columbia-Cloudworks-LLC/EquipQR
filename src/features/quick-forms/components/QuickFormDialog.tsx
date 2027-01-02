import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { QuickFormFieldsEditor } from './QuickFormFieldsEditor';
import type { QuickForm } from '@/features/quick-forms/services/quickFormsService';
import {
  parseQuickFormData,
  type QuickFormData,
  type QuickFormField,
} from '@/features/quick-forms/types/quickForm';

export interface QuickFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When set, the dialog edits this form; otherwise it creates a new one. */
  editingForm: QuickForm | null;
  onSubmit: (input: {
    name: string;
    description: string | null;
    formData: QuickFormData;
  }) => Promise<void>;
  isSaving: boolean;
}

export function QuickFormDialog({
  open,
  onOpenChange,
  editingForm,
  onSubmit,
  isSaving,
}: QuickFormDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [fields, setFields] = useState<QuickFormField[]>([]);
  const [collectLocation, setCollectLocation] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingForm) {
      const parsed = parseQuickFormData(editingForm.form_data);
      setName(editingForm.name);
      setDescription(editingForm.description ?? '');
      setFields(parsed.fields);
      setCollectLocation(parsed.collectLocation === true);
    } else {
      setName('');
      setDescription('');
      setFields([]);
      setCollectLocation(false);
    }
  }, [open, editingForm]);

  const firstBlank = fields.findIndex(field => !field.label.trim());
  const canSave = name.trim().length > 0 && fields.length > 0 && firstBlank === -1 && !isSaving;

  const handleSave = async () => {
    if (!canSave) return;
    await onSubmit({
      name: name.trim(),
      description: description.trim() || null,
      formData: {
        fields: fields.map((field) => ({ ...field, label: field.label.trim() })),
        collectLocation,
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!isSaving) onOpenChange(next); }}>
      <DialogContent className="max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editingForm ? 'Edit Quick Form' : 'New Quick Form'}</DialogTitle>
          <DialogDescription>
            Anyone with the QR link can respond without signing in. All users share
            one limit per form of five submissions per hour, at least 10 minutes apart.
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={isSaving} inert={isSaving} className="min-w-0 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="quick-form-name">Form name</Label>
            <Input
              id="quick-form-name"
              value={name}
              placeholder="e.g. Opening inspection"
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="quick-form-description">Description (optional)</Label>
            <Textarea
              id="quick-form-description"
              value={description}
              placeholder="Shown to submitters at the top of the form"
              rows={2}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-2">
            <Switch
              id="quick-form-collect-location"
              checked={collectLocation}
              onCheckedChange={setCollectLocation}
            />
            <Label htmlFor="quick-form-collect-location" className="text-sm">
              Ask submitters for their GPS location (optional consent)
            </Label>
          </div>

          {collectLocation && (
            <p className="text-sm text-muted-foreground">The GPS prompt appears only when your organization allows location collection.</p>
          )}

          <div className="space-y-1.5">
            <Label>Fields</Label>
            <QuickFormFieldsEditor fields={fields} onChange={setFields} />
            {firstBlank !== -1 && (
              <p role="status" className="text-sm text-destructive">Enter a label for question {firstBlank + 1} or remove it before saving.</p>
            )}
          </div>
        </fieldset>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
            Cancel
          </Button>
          <Button onClick={() => void handleSave()} disabled={!canSave}>
            {isSaving ? 'Saving…' : editingForm ? 'Save changes' : 'Create form'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
