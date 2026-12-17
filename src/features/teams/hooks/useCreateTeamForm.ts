import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useTeamMutations } from './useTeamManagement';
import { useCustomerMutations } from './useCustomerAccount';
import { buildTeamCreatePayload, emptyTeamCreateFieldsValue, resolveTeamCreateCustomerId } from '../utils/teamCreateFields';

type SavedCustomer = { id: string; name: string };

export function useCreateTeamForm(organizationId: string, onCreated: (team: { id: string; name: string }) => void) {
  const { user } = useAuth();
  const { toast } = useToast();
  const { createTeamWithCreator } = useTeamMutations();
  const { create } = useCustomerMutations(organizationId);
  const queryClient = useQueryClient();
  const [fields, setFields] = useState(emptyTeamCreateFieldsValue);
  const [nameError, setNameError] = useState('');
  const [savedCustomer, setSavedCustomer] = useState<SavedCustomer>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || !organizationId) return;
    if (!user?.id) {
      toast({ title: 'Sign in to create a team', variant: 'destructive' });
      return;
    }
    if (!fields.name.trim()) {
      setNameError('Team name is required');
      return;
    }
    if (fields.showNewAccount && !fields.newAccountName.trim()) return;

    submitting.current = true;
    setIsSubmitting(true);
    let newAccount: SavedCustomer | undefined;
    try {
      const customerId = await resolveTeamCreateCustomerId(organizationId, fields, input => create.mutateAsync(input));
      // Customer creation commits separately. Reuse the saved account on a team retry,
      // even if the customer list has not finished refreshing.
      if (customerId && fields.showNewAccount) {
        newAccount = { id: customerId, name: fields.newAccountName.trim() };
      }
      const team = await createTeamWithCreator.mutateAsync({
        teamData: buildTeamCreatePayload(organizationId, fields, customerId),
        creatorId: user.id,
      });
      void queryClient.invalidateQueries({ queryKey: ['access-snapshot'] });
      void queryClient.invalidateQueries({ queryKey: ['teams', organizationId] });
      onCreated(team);
    } catch {
      // The mutation hooks display errors. Preserve an already created account for the retry.
      if (newAccount) {
        setSavedCustomer(newAccount);
        setFields({ ...fields, selectedCustomerId: newAccount.id, showNewAccount: false, newAccountName: '' });
      }
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  const submitLabel = isSubmitting ? 'Creating…' : fields.showNewAccount ? 'Create team and customer' : 'Create Team';
  return {
    handleSubmit, isSubmitting, submitLabel,
    disabled: isSubmitting || (fields.showNewAccount && !fields.newAccountName.trim()),
    fieldProps: {
      organizationId, value: fields, savedCustomer,
      nameError: fields.name.trim() ? undefined : nameError,
      onChange: setFields,
    },
  };
}
