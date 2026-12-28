import type { EquipmentClassification } from '../types/equipment';

type Use = NonNullable<EquipmentClassification['asset_classification']>;
type Kind = NonNullable<EquipmentClassification['equipment_kind']>;

export const uses = {
  resale_inventory: 'Resale inventory',
  rental_fleet: 'Rental fleet',
  rental_and_resale: 'Rental and resale',
  shop_use: 'Internal shop use',
} satisfies Record<Use, string>;

export const kinds = {
  off_road: 'Off-road machine',
  motor_vehicle: 'On-road vehicle',
  trailer: 'Trailer',
  attachment: 'Attachment',
  other: 'Other',
} satisfies Record<Kind, string>;

export function ownershipLabel(machine: EquipmentClassification) {
  if (machine.ownership_type === 'customer') return 'Customer-owned';
  if (machine.ownership_type === 'shop' && machine.asset_classification) {
    return 'Shop-owned · ' + uses[machine.asset_classification];
  }
  return 'Ownership unconfirmed';
}

export function classificationLabel(machine: EquipmentClassification) {
  const kind = machine.equipment_kind;
  return ownershipLabel(machine) + (kind ? ' · ' + kinds[kind] : '');
}
