import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deleteEquipmentCascade } from '@/features/equipment/services/deleteEquipmentService';
import { useToast } from '@/hooks/use-toast';
import { isDashboardQuery } from '@/lib/queryKeys/dashboard';

export const useDeleteEquipment = () => {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: ({ equipmentId, orgId }: { equipmentId: string; orgId: string }) => 
      deleteEquipmentCascade(equipmentId, orgId),
    onSuccess: (_, { orgId }) => {
      for (const key of ['equipment', 'work-orders', 'equipment-status-counts']) {
        queryClient.invalidateQueries({ queryKey: [key, orgId] });
      }
      queryClient.invalidateQueries({ predicate: ({ queryKey }) => isDashboardQuery(queryKey, orgId) });

      toast({
        title: "Equipment Deleted",
        description: "The equipment and all associated data have been permanently deleted.",
      });
    },
    onError: (error: unknown) => {
      console.error('Delete equipment error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Failed to delete equipment. Please try again.';
      toast({
        title: "Delete Failed",
        description: errorMessage,
        variant: "destructive",
      });
    }
  });
};