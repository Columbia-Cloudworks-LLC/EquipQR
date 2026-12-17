
import React from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useCreateTeamForm } from '../hooks/useCreateTeamForm';
import { TeamCreateFields } from './TeamCreateFields';

interface CreateTeamDialogProps {
  open: boolean;
  onClose: () => void;
  organizationId: string;
}

function TeamForm({ organizationId, onClose }: Omit<CreateTeamDialogProps, 'open'>) {
  const { toast } = useToast();
  const form = useCreateTeamForm(organizationId, () => {
    toast({ title: 'Success', description: 'Team created successfully' });
    onClose();
  });
  return (
    <form onSubmit={form.handleSubmit} className="space-y-4">
      <fieldset disabled={form.isSubmitting} className="min-w-0">
        <TeamCreateFields {...form.fieldProps} idPrefix="create-team" />
      </fieldset>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={form.isSubmitting} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={form.disabled}>{form.submitLabel}</Button>
      </DialogFooter>
    </form>
  );
}

const CreateTeamDialog: React.FC<CreateTeamDialogProps> = ({ open, onClose, organizationId }) => (
  <Dialog open={open} onOpenChange={onClose}>
    <DialogContent className="sm:max-w-120 max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Create New Team</DialogTitle>
        <DialogDescription>
          Create a new team to organize your maintenance work and assign team members.
        </DialogDescription>
      </DialogHeader>
      <TeamForm key={organizationId} organizationId={organizationId} onClose={onClose} />
    </DialogContent>
  </Dialog>
);

export default CreateTeamDialog;
