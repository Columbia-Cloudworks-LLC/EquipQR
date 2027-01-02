import { useOrganization } from '@/contexts/OrganizationContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useIsPartsManager } from '@/features/inventory/hooks/usePartsManagers';
import { useIsPartsConsumer } from '@/features/inventory/hooks/usePartsConsumers';

export function useInventoryAccess() {
  const { currentOrganization } = useOrganization();
  const { canViewInventory, canManageInventory } = usePermissions();
  const orgId = currentOrganization?.id;
  const manager = useIsPartsManager(orgId);
  const consumer = useIsPartsConsumer(orgId);
  const isPartsManager = manager.data ?? false;
  const isPartsConsumer = consumer.data ?? false;

  const canView = canViewInventory(isPartsManager, isPartsConsumer);
  const canEdit = canManageInventory(isPartsManager);

  const failed = [manager, consumer].filter(query =>
    query.data === undefined && (query.isError || query.isPaused)
  );
  const recovery: { retryAccess?: () => void } = {};
  if (!canView && failed.length) {
    recovery.retryAccess = () => failed.forEach(query => void query.refetch());
  }

  return {
    ...recovery,
    currentOrganization,
    canView,
    canEdit,
    isPartsManager,
    isPartsConsumer,
    isLoading: !canView && (manager.isLoading || consumer.isLoading),
  };
}

