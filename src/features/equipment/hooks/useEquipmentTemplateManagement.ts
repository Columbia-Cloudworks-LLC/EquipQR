import { useMutation, useQueryClient } from '@tanstack/react-query';
import { EquipmentTemplateService } from '@/features/equipment/services/equipmentTemplateService';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useSelectedTeam } from '@/hooks/useSelectedTeam';
import { toast } from 'sonner';
import { queryKeys } from '@/lib/queryKeys';

// Hook for bulk template assignment
export const useBulkAssignTemplate = () => {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const { selectedTeamId } = useSelectedTeam();

  return useMutation({
    mutationFn: ({ equipmentIds, templateId }: { equipmentIds: string[]; templateId: string }) => {
      if (!currentOrganization) throw new Error('Select an organization first');
      return EquipmentTemplateService.bulkAssignTemplate(equipmentIds, templateId, currentOrganization.id, selectedTeamId);
    },
    onSuccess: async ({ successCount, errorCount }) => {
      if (currentOrganization?.id) {
        await queryClient.invalidateQueries({
          queryKey: queryKeys.equipment.list(currentOrganization.id) 
        });
      }
      
      if (errorCount) {
        toast.error(`${successCount} assigned. ${errorCount} failed. Review the remaining selection and retry.`);
      } else if (successCount > 0) {
        toast.success(`Template assigned to ${successCount} equipment record${successCount === 1 ? '' : 's'}`);
      }
    },
    onError: (error) => {
      console.error('Error in bulk template assignment:', error);
      toast.error('Failed to assign template');
    }
  });
};
