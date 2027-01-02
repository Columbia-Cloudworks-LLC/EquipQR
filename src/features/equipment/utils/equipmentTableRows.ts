import type { EquipmentTableColumnKey } from '@/features/equipment/components/equipmentTableColumns';
import {
  getStatusDisplayInfo,
  safeFormatDate,
} from '@/features/equipment/utils/equipmentHelpers';
import { defaultUserSettings, type UserSettings } from '@/types/settings';

export interface EquipmentTableRow {
  id: string;
  name: string;
  manufacturer: string;
  model: string;
  serial_number: string;
  service_released_at?: string | null;
  status: string;
  location: string;
  last_maintenance?: string | null;
  image_url?: string | null;
  team_name?: string;
  team_id?: string | null;
  working_hours?: number | null;
}

export function getEquipmentTableCellDisplayValue(
  row: EquipmentTableRow,
  columnKey: EquipmentTableColumnKey,
  settings: UserSettings = defaultUserSettings,
): string {
  switch (columnKey) {
    case 'name':
      return row.name;
    case 'status':
      return getStatusDisplayInfo(row.status).label;
    case 'manufacturer':
      return row.manufacturer || '—';
    case 'model':
      return row.model || '—';
    case 'serial_number':
      return row.serial_number || '—';
    case 'working_hours':
      return row.working_hours != null ? row.working_hours.toLocaleString() : '—';
    case 'location':
      return row.location || '—';
    case 'team_name':
      return row.team_name || '—';
    case 'last_maintenance':
      if (!row.last_maintenance) return '—';
      return safeFormatDate(row.last_maintenance, settings) ?? '—';
    default: {
      const exhaustive: never = columnKey;
      return exhaustive;
    }
  }
}
