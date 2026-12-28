import React from 'react';
import { Button } from "@/components/ui/button";

interface EquipmentFormActionsProps {
  isEdit: boolean;
  creatingTeam?: boolean;
  isPending: boolean;
  onClose: () => void;
}

const EquipmentFormActions: React.FC<EquipmentFormActionsProps> = ({
  isEdit,
  creatingTeam,
  isPending,
  onClose
}) => {
  return (
    <div className="flex flex-wrap items-center gap-2 justify-end" data-testid="equipment-form-actions">
      {creatingTeam && <p className="text-sm text-muted-foreground">Finish creating the team or cancel it above to continue.</p>}
      <Button type="button" variant="outline" onClick={onClose}>
        Cancel
      </Button>
      <Button type="submit" disabled={isPending || creatingTeam}>
        {isPending ? (isEdit ? 'Updating...' : 'Creating...') : (isEdit ? 'Update Equipment' : 'Create Equipment')}
      </Button>
    </div>
  );
};

export default EquipmentFormActions;