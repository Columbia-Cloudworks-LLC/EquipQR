import { ORGANIZATION_INTEGRATIONS_PATH } from '../constants/routes';
import { announceIntegrationChange } from './useIntegrationChanges';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { disconnectGoogleWorkspace } from '@/services/google-workspace';
import { googleWorkspace } from '@/lib/queryKeys';
import { useAppToast } from '@/hooks/useAppToast';
import { assertCanManageGoogleWorkspaceIntegration } from '@/features/organization/utils/googleWorkspaceManageAccess';

export function useGoogleWorkspaceDisconnect(organizationId: string | undefined) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useAppToast();

  return useMutation({
    mutationFn: async () => {
      if (!organizationId) {
        throw new Error('Organization is required to disconnect Google Workspace.');
      }

      await assertCanManageGoogleWorkspaceIntegration(organizationId);
      return disconnectGoogleWorkspace(organizationId);
    },
    onSuccess: async (result) => {
      announceIntegrationChange('google');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: googleWorkspace.root }),
        queryClient.invalidateQueries({ queryKey: googleWorkspace.onboardingRoot }),
      ]);

      toast({
        title: 'Google Workspace disconnected',
        description: result.domain
          ? `Disconnected from ${result.domain}. Reconnect from Integrations.`
          : 'Google Workspace has been disconnected. Reconnect from Integrations.',
      });

      navigate(ORGANIZATION_INTEGRATIONS_PATH, {
        replace: true,
        state: { workspaceReconnect: { organizationId, domain: result.domain } },
      });
    },
    onError: (error: Error) => {
      toast({
        title: 'Failed to disconnect',
        description: error.message || 'Please try again.',
        variant: 'error',
      });
    },
  });
}
