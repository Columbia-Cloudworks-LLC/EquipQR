import React from 'react';
import { useUnifiedPermissions } from '@/hooks/useUnifiedPermissions';
import EquipmentCard from './EquipmentCard';
import EquipmentEmptyState from './EquipmentEmptyState';
import EquipmentTable from './EquipmentTable';
import type { EquipmentViewMode } from './EquipmentCard';
import type { EquipmentPMStatus } from '@/features/equipment/hooks/useEquipmentPMStatus';
import type { SortConfig } from '@/features/equipment/hooks/useEquipmentFiltering';

interface Equipment {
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
  team_id?: string | null;
  team_name?: string;
}

interface EquipmentGridProps {
  equipment: Equipment[];
  hasLocalFilters?: boolean;
  teamScoped?: boolean;
  searchQuery: string;
  statusFilter: string;
  organizationName: string;
  canCreate: boolean;
  onShowQRCode: (id: string) => void;
  onAddEquipment: () => void;
  onClearFilters?: () => void;
  viewMode?: EquipmentViewMode;
  pmStatuses?: Map<string, EquipmentPMStatus>;
  sortConfig?: SortConfig;
  onSortChange?: (field: string, direction?: 'asc' | 'desc') => void;
  /** Forwarded to `EquipmentTable` when `viewMode === 'table'`. */
  visibleColumns?: Record<string, boolean>;
}

const EquipmentGrid: React.FC<EquipmentGridProps> = ({
  equipment,
  searchQuery,
  hasLocalFilters,
  teamScoped,
  statusFilter,
  organizationName,
  canCreate,
  onShowQRCode,
  onAddEquipment,
  onClearFilters,
  viewMode = 'grid',
  pmStatuses,
  sortConfig,
  onSortChange,
  visibleColumns,
}) => {
  const { workOrders } = useUnifiedPermissions();
  if (equipment.length === 0) {
    return (
      <EquipmentEmptyState
        hasLocalFilters={hasLocalFilters}
        teamScoped={teamScoped}
        searchQuery={searchQuery}
        statusFilter={statusFilter}
        organizationName={organizationName}
        canCreate={canCreate}
        onAddEquipment={onAddEquipment}
        onClearFilters={onClearFilters}
      />
    );
  }

  if (viewMode === 'table') {
    return (
      <EquipmentTable
        equipment={equipment}
        canCreateWorkOrder={workOrders.canCreateForTeam}
        onShowQRCode={onShowQRCode}
        pmStatuses={pmStatuses}
        sortConfig={sortConfig}
        onSortChange={onSortChange}
        visibleColumns={visibleColumns}
      />
    );
  }

  return (
    <div className="flex min-w-0 w-full flex-col gap-2 md:grid md:grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] md:gap-4">
      {equipment.map((item, index) => (
        <div key={item.id} className="min-w-0 md:cv-auto-lg md:h-full">
          <EquipmentCard
            equipment={item}
            canCreateWorkOrder={workOrders.canCreateForTeam(item.team_id)}
            onShowQRCode={onShowQRCode}
            viewMode="grid"
            pmStatus={pmStatuses?.get(item.id)}
            listIndex={index}
          />
        </div>
      ))}
    </div>
  );
};

export default EquipmentGrid;
