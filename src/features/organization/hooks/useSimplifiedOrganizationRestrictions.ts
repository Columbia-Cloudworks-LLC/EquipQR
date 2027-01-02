import { isSingleUserShop } from '@/utils/singleUserShop';
import { useOrganization } from '@/contexts/OrganizationContext';
import { getSimplifiedOrganizationRestrictions, getRestrictionMessage } from '@/utils/simplifiedOrganizationRestrictions';

export const useSimplifiedOrganizationRestrictions = () => {
  const { currentOrganization, isLoading } = useOrganization();

  // Billing is disabled - all features are enabled
  const restrictions = getSimplifiedOrganizationRestrictions();

  const checkRestriction = (restriction: keyof typeof restrictions) => {
    return {
      allowed: restrictions[restriction],
      message: restrictions[restriction] ? '' : getRestrictionMessage(restriction),
      upgradeMessage: restrictions.upgradeMessage
    };
  };

  const isSingleUser = isSingleUserShop(currentOrganization);

  return {
    restrictions,
    checkRestriction,
    getRestrictionMessage,
    isSingleUser,
    canUpgrade: true, // Billing is disabled - all features are free
    isLoading
  };
};