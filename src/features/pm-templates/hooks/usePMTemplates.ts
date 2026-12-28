import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { pmChecklistTemplatesService, PMTemplate, PMTemplateSummary, templateToSummary } from '@/features/pm-templates/services/pmChecklistTemplatesService';
import { PMChecklistItem } from '@/features/pm-templates/services/preventativeMaintenanceService';
import { queryKeys } from '@/lib/queryKeys';
import { toast } from 'sonner';
import { pmIntervalPolicyService } from '@/features/pm-templates/services/pmIntervalPolicyService';

type PMTemplateListQueryOptions = {
  enabled?: boolean;
  staleTime?: number;
  gcTime?: number;
};

function pmTemplatesListQueryOptions(
  organizationId: string | undefined,
  options: PMTemplateListQueryOptions = {},
) {
  const enabledFlag = options.enabled ?? true;
  const orgId = organizationId ?? '';

  return {
    queryKey: queryKeys.pmTemplates.list(orgId),
    queryFn: () => pmChecklistTemplatesService.listTemplates(orgId),
    enabled: enabledFlag && !!organizationId,
    staleTime: options.staleTime ?? 30 * 60 * 1000,
    gcTime: options.gcTime ?? 60 * 60 * 1000,
    select: (data: PMTemplate[]): PMTemplateSummary[] => data.map(templateToSummary),
  };
}

/** List PM templates for an explicit org id (e.g. QR flows outside OrganizationContext scope). */
export const usePMTemplatesForOrganization = (
  organizationId: string | undefined,
  options: PMTemplateListQueryOptions = {},
) => useQuery(pmTemplatesListQueryOptions(organizationId, options));

// Query hook for fetching PM templates
export const usePMTemplates = (options: { enabled?: boolean } = {}) => {
  const { currentOrganization } = useOrganization();

  return useQuery(
    pmTemplatesListQueryOptions(currentOrganization?.id, options),
  );
};

// Query hook for fetching a specific template
export const usePMTemplate = (templateId: string) => {
  const organizationId = useOrganization().currentOrganization?.id;
  return useQuery({
    queryKey: [...queryKeys.pmTemplates.byId(templateId), organizationId],
    queryFn: async () => {
      const template = await pmChecklistTemplatesService.getTemplate(templateId);
      return template?.organization_id && template.organization_id !== organizationId ? null : template;
    },
    enabled: !!templateId && !!organizationId,
    staleTime: 30 * 60 * 1000, // 30 min — templates change rarely, keep for offline
    gcTime: 60 * 60 * 1000,    // 1 hr
  });
};

// Mutation hook for creating a new template
export const useCreatePMTemplate = () => {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (templateData: {
      name: string;
      description?: string;
      template_data: PMChecklistItem[];
      interval_value?: number | null;
      interval_type?: 'days' | 'hours' | null;
    }) => {
      if (!currentOrganization?.id || !user?.id) {
        throw new Error('Organization or user not found');
      }

      return pmChecklistTemplatesService.createTemplate({
        organizationId: currentOrganization.id,
        name: templateData.name,
        description: templateData.description,
        template_data: templateData.template_data,
        interval_value: templateData.interval_value,
        interval_type: templateData.interval_type,
        created_by: user.id
      });
    },
    onSuccess: () => {
      if (currentOrganization?.id) {
        queryClient.invalidateQueries({ 
          queryKey: queryKeys.pmTemplates.list(currentOrganization.id) 
        });
      }
      toast.success('Template created successfully');
    },
    onError: (error) => {
      console.error('Error creating template:', error);
      if (error.message?.includes('insufficient privileges') || error.message?.includes('permission')) {
        toast.error('Custom PM templates require user licenses. Please upgrade your plan.');
      } else {
        toast.error('Failed to create template');
      }
    }
  });
};

// Mutation hook for updating a template
export const useUpdatePMTemplate = () => {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async ({ 
      templateId, 
      updates 
    }: { 
      templateId: string; 
      updates: {
        name?: string;
        description?: string;
        template_data?: PMChecklistItem[];
        interval_value?: number | null;
        interval_type?: 'days' | 'hours' | null;
      };
    }) => {
      if (!user?.id) {
        throw new Error('User not found');
      }

      return pmChecklistTemplatesService.updateTemplate(templateId, {
        ...updates,
        updated_by: user.id
      });
    },
    onSuccess: (updatedTemplate) => {
      if (currentOrganization?.id) {
        queryClient.invalidateQueries({ 
          queryKey: queryKeys.pmTemplates.list(currentOrganization.id) 
        });
      }
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.pmTemplates.byId(updatedTemplate.id) 
      });
      toast.success('Template updated successfully');
    },
    onError: (error) => {
      console.error('Error updating template:', error);
      if (error.message?.includes('insufficient privileges') || error.message?.includes('permission')) {
        toast.error('Custom PM templates require user licenses. Please upgrade your plan.');
      } else {
        toast.error('Failed to update template');
      }
    }
  });
};

// Mutation hook for deleting a template
export const useDeletePMTemplate = () => {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();

  return useMutation({
    mutationFn: pmChecklistTemplatesService.deleteTemplate,
    onSuccess: () => {
      if (currentOrganization?.id) {
        queryClient.invalidateQueries({ 
          queryKey: queryKeys.pmTemplates.list(currentOrganization.id) 
        });
      }
      toast.success('Template deleted successfully');
    },
    onError: (error: unknown) => {
      console.error('Error deleting template:', error);
      const errorMessage = error instanceof Error ? error.message : '';
      if (errorMessage.includes('protected')) {
        toast.error('Cannot delete protected template');
      } else {
        toast.error('Failed to delete template');
      }
    }
  });
};

// Mutation hook for cloning a template
export const useClonePMTemplate = () => {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();

  return useMutation({
    mutationFn: async ({ 
      sourceId, 
      newName 
    }: { 
      sourceId: string; 
      newName?: string; 
    }) => {
      if (!currentOrganization?.id) {
        throw new Error('Organization not found');
      }

      return pmChecklistTemplatesService.cloneTemplate(
        sourceId, 
        currentOrganization.id, 
        newName
      );
    },
    onSuccess: async (clonedTemplate) => {
      if (currentOrganization?.id) {
        if (clonedTemplate.interval_value && clonedTemplate.interval_type) {
          try {
            await pmIntervalPolicyService.upsertPolicy(
              currentOrganization.id,
              { scopeType: 'template', templateId: clonedTemplate.id },
              {
                mode: 'custom',
                intervalValue: clonedTemplate.interval_value,
                intervalType: clonedTemplate.interval_type,
              }
            );
          } catch (policyError) {
            console.error('Error syncing cloned template PM schedule policy:', policyError);
            toast.error('Template cloned, but PM schedule policy was not synced');
          }
        }
        queryClient.invalidateQueries({ 
          queryKey: queryKeys.pmTemplates.list(currentOrganization.id) 
        });
        queryClient.invalidateQueries({
          queryKey: queryKeys.pmIntervalPolicies.byTemplate(
            currentOrganization.id,
            clonedTemplate.id
          ),
        });
      }
      toast.success('Template cloned successfully');
    },
    onError: (error) => {
      console.error('Error cloning template:', error);
      if (error.message?.includes('insufficient privileges') || error.message?.includes('permission')) {
        toast.error('Custom PM templates require user licenses. Please upgrade your plan.');
      } else {
        toast.error('Failed to clone template');
      }
    }
  });
};

