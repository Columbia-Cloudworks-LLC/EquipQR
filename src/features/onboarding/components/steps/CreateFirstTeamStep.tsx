import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useToast } from '@/hooks/use-toast';
import { TeamCreateFields } from '@/features/teams/components/TeamCreateFields';
import { useCreateTeamForm } from '@/features/teams/hooks/useCreateTeamForm';

const shopTypes = {
  fleet: { label: 'Our own fleet', example: 'Yard crew', guidance: 'Name the crew that maintains your fleet. Leave Customer Account blank.' },
  customers: { label: 'Customer equipment', example: 'River Road Construction', guidance: 'Name the team for your first customer, then choose or create their billing account.' },
  both: { label: 'Both', example: 'Yard crew or River Road Construction', guidance: 'Start with one team. Keep your own loader on a crew without a billing account and a customer’s excavator on a separate team linked to their account.' },
};

interface CreateFirstTeamStepProps {
  onTeamCreated: (teamId: string) => void;
}

export const CreateFirstTeamStep: React.FC<CreateFirstTeamStepProps> = ({ onTeamCreated }) => {
  const { currentOrganization } = useOrganization();
  if (!currentOrganization?.id) return null;
  return <FirstTeamForm key={currentOrganization.id} organizationId={currentOrganization.id} onTeamCreated={onTeamCreated} />;
};

function FirstTeamForm({ organizationId, onTeamCreated }: CreateFirstTeamStepProps & { organizationId: string }) {
  const { toast } = useToast();
  const [choice, setChoice] = useState<keyof typeof shopTypes>();
  const form = useCreateTeamForm(organizationId, team => {
    toast({ title: 'Team created', description: `"${team.name}" is ready for equipment.` });
    onTeamCreated(team.id);
  });

  return (
    <form onSubmit={form.handleSubmit} className="space-y-6" data-testid="onboarding-step-create-team">
      <fieldset disabled={form.isSubmitting} className="min-w-0 space-y-4">
        <legend className="font-medium">What do you service?</legend>
        <div className="flex flex-wrap gap-2">
          {Object.entries(shopTypes).map(([key, option]) => (
            <label key={key} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm has-checked:border-primary">
              <input type="radio" name="shop-type" checked={key === choice}
                onChange={() => setChoice(key as keyof typeof shopTypes)} />
              {option.label}
            </label>
          ))}
        </div>
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {choice ? shopTypes[choice].guidance : 'Choose a setup tip or go straight to your first team. You can add other teams later.'}
        </p>
        <TeamCreateFields {...form.fieldProps} idPrefix="onboarding-team"
          teamExample={choice ? shopTypes[choice].example : undefined} />
      </fieldset>
      <div className="flex justify-end">
        <Button type="submit" disabled={form.disabled}>{form.submitLabel}</Button>
      </div>
    </form>
  );
}
