import { isSingleUserShop } from '@/utils/singleUserShop';
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Users } from 'lucide-react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { useTeamMutations } from '@/features/teams/hooks/useTeamManagement';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import { TeamCreateFields } from '@/features/teams/components/TeamCreateFields';
import {
  buildTeamCreatePayload,
  validateTeamCreateFields,
  emptyTeamCreateFieldsValue,
} from '@/features/teams/utils/teamCreateFields';

interface CreateFirstTeamStepProps {
  onTeamCreated: (teamId: string) => void;
}

export const CreateFirstTeamStep: React.FC<CreateFirstTeamStepProps> = ({ onTeamCreated }) => {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const { createTeamWithCreator } = useTeamMutations();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [fields, setFields] = useState(emptyTeamCreateFieldsValue);
  const [nameError, setNameError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [customize, setCustomize] = useState(false);
  const quickSetup = isSingleUserShop(currentOrganization) && !customize;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !currentOrganization?.id || !user?.id) return;
    const input = quickSetup ? { ...emptyTeamCreateFieldsValue(), name: 'My shop' } : fields;
    const error = validateTeamCreateFields(input);
    if (error) {
      if (error.field === 'name') setNameError(error.message);
      else toast({ title: error.message, variant: 'destructive' });
      return;
    }

    setIsSubmitting(true);
    try {
      const team = await createTeamWithCreator.mutateAsync({
        teamData: buildTeamCreatePayload(currentOrganization.id, input),
        ...(input.showNewAccount && { newCustomerName: input.newAccountName.trim() }),
        creatorId: user.id,
      });

      queryClient.invalidateQueries({ queryKey: ['access-snapshot'] });
      queryClient.invalidateQueries({ queryKey: ['teams', currentOrganization.id] });

      toast({
        title: 'Team created',
        description: `"${team.name}" is ready for equipment.`,
      });

      onTeamCreated(team.id);
    } catch (error) {
      console.error('Create first team failed:', error);
      toast({
        title: 'Could not create team',
        description: 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!currentOrganization?.id) {
    return null;
  }

  if (quickSetup) {
    return (
      <form onSubmit={handleSubmit} className="space-y-5" data-testid="onboarding-step-create-team">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">Start with My shop</h2>
          <p>Keep your equipment and work orders together in a team called My shop.
            You can run it yourself and invite people by email later.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Setting up…' : 'Continue with My shop'}
          </Button>
          <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => setCustomize(true)}>
            Choose a different name or customer
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" data-testid="onboarding-step-create-team">
      <Alert>
        <Users className="h-4 w-4" />
        <AlertTitle>What is a team?</AlertTitle>
        <AlertDescription>
          A team can represent people in a department at your organization, or a customer whose
          heavy equipment you service. Equipment and work orders are organized by team so invoices
          reach the right account.
        </AlertDescription>
      </Alert>

      <TeamCreateFields
        organizationId={currentOrganization.id}
        value={fields}
        onChange={(next) => {
          setFields(next);
          if (next.name.trim()) setNameError('');
        }}
        nameError={nameError}
        idPrefix="onboarding-team"
      />

      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Creating team...' : 'Continue'}
        </Button>
      </div>
    </form>
  );
};
