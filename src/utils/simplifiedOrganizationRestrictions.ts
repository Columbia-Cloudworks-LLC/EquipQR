export interface SimplifiedOrganizationRestrictions {
  canManageTeams: boolean;
  canAssignEquipmentToTeams: boolean;
  canUploadImages: boolean;
  canAccessFleetMap: boolean;
  canInviteMembers: boolean;
  canCreateCustomPMTemplates: boolean;
  hasAvailableSlots: boolean;
  upgradeMessage: string;
}

/**
 * Get simplified organization restrictions - billing is permanently disabled, so all features are enabled
 */
export const getSimplifiedOrganizationRestrictions = (): SimplifiedOrganizationRestrictions => {
  // Billing is permanently disabled - grant all features to all organizations
  return {
    canManageTeams: true,
    canAssignEquipmentToTeams: true,
    canUploadImages: true,
    canAccessFleetMap: true,
    canInviteMembers: true,
    canCreateCustomPMTemplates: true,
    hasAvailableSlots: true,
    upgradeMessage: ''
  };
};

export const getRestrictionMessage = (restriction: keyof SimplifiedOrganizationRestrictions): string => {
  const messages = {
    canManageTeams: 'Team management requires an owner or administrator.',
    canAssignEquipmentToTeams: 'Equipment team assignment is unavailable for this account.',
    canUploadImages: 'Image uploads require access to this equipment.',
    canAccessFleetMap: 'Fleet Map is unavailable for this account.',
    canInviteMembers: 'Only owners and administrators can invite members.',
    canCreateCustomPMTemplates: 'Custom PM templates require an owner or administrator.',
    hasAvailableSlots: 'Check pending invitations before inviting another member.',
    upgradeMessage: 'Check your role in People & access.'
  };

  return messages[restriction];
};