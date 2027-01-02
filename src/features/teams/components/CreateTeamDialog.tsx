
import { VideoGuideLink } from '@/components/support/VideoGuideLink';
import React, { useState, useCallback } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from '@/hooks/useAuth';
import { useTeamMutations } from '@/features/teams/hooks/useTeamManagement';
import { useQueryClient } from '@tanstack/react-query';
import { TeamCreateFields } from '@/features/teams/components/TeamCreateFields';
import {
  buildTeamCreatePayload,
  validateTeamCreateFields,
  emptyTeamCreateFieldsValue,
} from '@/features/teams/utils/teamCreateFields';

interface CreateTeamDialogProps {
  open: boolean;
  onClose: () => void;
  organizationId: string;
}

const CreateTeamDialog: React.FC<CreateTeamDialogProps> = ({ open, onClose, organizationId }) => {
  const [fields, setFields] = useState(emptyTeamCreateFieldsValue);
  const [nameError, setNameError] = useState('');
  const { toast } = useToast();
  const { user } = useAuth();
  const { createTeamWithCreator } = useTeamMutations();
  const queryClient = useQueryClient();

  const resetForm = useCallback(() => {
    setFields(emptyTeamCreateFieldsValue());
    setNameError('');
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createTeamWithCreator.isPending) return;
    const error = validateTeamCreateFields(fields);
    if (error) {
      if (error.field === 'name') setNameError(error.message);
      else toast({ title: error.message, variant: 'destructive' });
      return;
    }

    if (!user?.id) {
      toast({
        title: "Error",
        description: "You must be logged in to create a team",
        variant: "destructive",
      });
      return;
    }

    try {
      await createTeamWithCreator.mutateAsync({
        teamData: buildTeamCreatePayload(organizationId, fields),
        ...(fields.showNewAccount && { newCustomerName: fields.newAccountName.trim() }),
        creatorId: user.id
      });

      toast({
        title: "Success",
        description: "Team created successfully",
      });

      queryClient.invalidateQueries({ queryKey: ['access-snapshot'] });
      
      resetForm();
      onClose();
    } catch (error) {
      console.error('Error creating team:', error);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !createTeamWithCreator.isPending) onClose(); }}>
      <DialogContent className="sm:max-w-120">
        <DialogHeader>
          <DialogTitle>Create New Team</DialogTitle>
          <DialogDescription>
            Create a new team to organize your maintenance work and assign team members.
          </DialogDescription>
          <VideoGuideLink article="teams/create-team">Watch how to create a team</VideoGuideLink>
        </DialogHeader>
        
        <form onSubmit={handleSubmit} className="space-y-4">
          <TeamCreateFields
            organizationId={organizationId}
            value={fields}
            onChange={(next) => {
              setFields(next);
              if (next.name.trim()) setNameError('');
            }}
            nameError={nameError}
            idPrefix="create-team"
          />

          <DialogFooter>
            <Button type="button" variant="outline" disabled={createTeamWithCreator.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={createTeamWithCreator.isPending || (fields.showNewAccount && !fields.newAccountName.trim())}>
              {createTeamWithCreator.isPending ? 'Creating...' : fields.showNewAccount ? 'Create team and customer' : 'Create Team'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default CreateTeamDialog;
