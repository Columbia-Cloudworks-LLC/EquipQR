import { Label } from '@/components/ui/label';
import { Timer } from 'lucide-react';
import { Tables } from '@/integrations/supabase/types';
import { InlineEditPMSchedule } from './InlineEditPMSchedule';
import { EquipmentPMTemplateField } from './EquipmentPMTemplateField';

type Equipment = Tables<'equipment'>;

const pmConfigHintClassName = 'mt-1 text-xs text-muted-foreground';
const pmConfigControlRowClassName = 'mt-2 flex min-h-10 min-w-0 items-center gap-1.5';

export interface EquipmentPMConfigFieldsProps {
  equipment: Equipment;
  canEdit: boolean;
  getCurrentTeamDisplay: () => string;
}

// Template and schedule share a two-column row on desktop (#1212).
export function EquipmentPMConfigFields({
  equipment,
  canEdit,
  getCurrentTeamDisplay,
}: EquipmentPMConfigFieldsProps) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-x-6 lg:gap-y-0">
      <EquipmentPMTemplateField equipment={equipment} />

      <div className="min-w-0 lg:row-span-3 lg:grid lg:grid-rows-subgrid">
        <Label className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Timer className="h-4 w-4 shrink-0" />
          PM Schedule
        </Label>
        <p className={pmConfigHintClassName}>
          Override the team or template default interval for this equipment.
        </p>
        <div className={pmConfigControlRowClassName}>
          <InlineEditPMSchedule
            equipmentId={equipment.id}
            organizationId={equipment.organization_id}
            teamName={getCurrentTeamDisplay()}
            canEdit={canEdit}
          />
        </div>
      </div>
    </div>
  );
}
