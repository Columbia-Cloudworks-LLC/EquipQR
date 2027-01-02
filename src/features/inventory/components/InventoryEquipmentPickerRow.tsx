import { searchMatchRank } from '@/utils/searchMatchRank';
import React from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Check } from 'lucide-react';

export type InventoryEquipmentPickerItem = {
  id: string;
  name: string;
  manufacturer?: string | null;
  model?: string | null;
  serial_number?: string | null;
  location?: string | null;
};

function equipmentIdentity(e: InventoryEquipmentPickerItem) {
  return ['Asset ' + e.id.slice(-8), e.serial_number && 'S/N ' + e.serial_number, e.location]
    .filter(Boolean)
    .join(' · ');
}
export function equipmentMatches(e: InventoryEquipmentPickerItem, term: string) {
  return [e.id, e.name, e.model, e.manufacturer, e.serial_number, e.location].some((value) =>
    value?.toLowerCase().includes(term.trim().toLowerCase())
  );
}
export function matchingEquipment(items: readonly InventoryEquipmentPickerItem[], term: string) {
  const rank = (item: InventoryEquipmentPickerItem) =>
    searchMatchRank(term, item.name, item.serial_number, item.manufacturer, item.model);
  return items.filter(item => equipmentMatches(item, term)).sort((a, b) => rank(a) - rank(b));
}

export function equipmentLabel(e: InventoryEquipmentPickerItem) {
  return { id: e.id, name: e.name + ' · ' + equipmentIdentity(e) };
}

export type InventoryEquipmentPickerRowProps = {
  equipment: InventoryEquipmentPickerItem;
  isSelected: boolean;
  onToggle: (equipmentId: string, checked: boolean) => void;
  selectedBadgeLabel?: string;
};

export function InventoryEquipmentPickerRow({
  equipment,
  isSelected,
  onToggle,
  selectedBadgeLabel,
}: InventoryEquipmentPickerRowProps) {
  return (
    <div key={equipment.id} className="flex items-center space-x-3 p-2 hover:bg-muted/50 rounded">
      <Checkbox
        aria-label={equipmentLabel(equipment).name}
        checked={isSelected}
        onCheckedChange={(checked) => onToggle(equipment.id, checked === true)}
      />
      <div className="flex-1 min-w-0">
        <div className="font-medium">{equipment.name}</div>
        <div className="text-sm text-muted-foreground">
          {equipment.manufacturer} {equipment.model}
        </div>
        <div className="break-words text-xs text-muted-foreground">{equipmentIdentity(equipment)}</div>
      </div>
      {isSelected && (
        <Badge variant="secondary" className="text-xs">
          <Check className="h-3 w-3 mr-1" />
          {selectedBadgeLabel}
        </Badge>
      )}
    </div>
  );
}
