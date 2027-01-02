import { useMemo } from 'react';
import { readPages } from '@/features/dashboard/utils/readPages';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { queryKeys } from '@/lib/queryKeys';

export interface EquipmentPMStatus {
  equipment_id: string;
  last_pm_completed_at: string;
  interval_value: number;
  interval_type: 'days' | 'hours';
  is_overdue: boolean;
  days_overdue: number | null;
  hours_overdue: number | null;
  template_name: string;
  source: 'equipment_policy' | 'team_policy' | 'template_policy' | 'template_default';
}

async function fetchEquipmentPMStatus(equipmentId: string): Promise<EquipmentPMStatus | null> {
  const { data, error } = await supabase
    .rpc('get_equipment_pm_status', { p_equipment_id: equipmentId });

  if (error) throw error;
  return (data?.[0] as EquipmentPMStatus | undefined) ?? null;
}

async function fetchOrgEquipmentPMStatuses(organizationId: string): Promise<EquipmentPMStatus[]> {
  const rows = await readPages(supabase
    .rpc('get_org_equipment_pm_statuses', { p_organization_id: organizationId })
    .order('equipment_id'));
  return rows as EquipmentPMStatus[];
}

// The organization-wide RPC evaluates every machine on every page. Passing
// bounded ID batches keeps this read proportional to the selected fleet.
export async function fetchDashboardPMStatuses(organizationId: string, ids: string[]) {
  const statuses: EquipmentPMStatus[] = [];
  const batchSize = 500;
  for (let start = 0; start < ids.length; start += batchSize) {
    const { data, error } = await supabase.rpc('get_dashboard_pm_statuses', {
      p_organization_id: organizationId,
      p_equipment_ids: ids.slice(start, start + batchSize),
    });
    if (error) throw error;
    statuses.push(...(data ?? []) as EquipmentPMStatus[]);
  }
  return statuses;
}

export function useDashboardPMStatuses(
  organizationId: string | undefined, equipment: readonly { id: string }[] | undefined,
) {
  const ids = useMemo(() => equipment?.map(item => item.id) ?? [], [equipment]);
  return useQuery({
    queryKey: [...queryKeys.pmStatus.byOrg(organizationId ?? ''), 'dashboard', ids],
    queryFn: () => fetchDashboardPMStatuses(organizationId!, ids),
    enabled: !!organizationId && equipment !== undefined,
    staleTime: 5 * 60 * 1000,
  });
}

export function useEquipmentPMStatus(equipmentId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.pmStatus.byEquipment(equipmentId ?? ''),
    queryFn: () => fetchEquipmentPMStatus(equipmentId!),
    enabled: !!equipmentId,
    staleTime: 5 * 60 * 1000,
  });
}

export function useOrgEquipmentPMStatuses(organizationId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.pmStatus.byOrg(organizationId ?? ''),
    queryFn: () => fetchOrgEquipmentPMStatuses(organizationId!),
    enabled: !!organizationId,
    staleTime: 5 * 60 * 1000,
  });
}

export type PMComplianceLevel = 'current' | 'due_soon' | 'overdue' | 'no_interval';

export function getPMComplianceLevel(status: EquipmentPMStatus | null | undefined): PMComplianceLevel {
  if (!status) return 'no_interval';
  if (status.is_overdue) return 'overdue';

  if (status.interval_type === 'days' && status.days_overdue !== null) {
    // The interval service counts calendar days, including a due day of zero.
    const daysUsed = status.interval_value + status.days_overdue;
    if (daysUsed >= status.interval_value * 0.8) return 'due_soon';
  }

  if (status.interval_type === 'hours' && status.hours_overdue !== null) {
    const hoursUsed = status.interval_value + status.hours_overdue;
    if (hoursUsed >= status.interval_value * 0.8) return 'due_soon';
  }

  return 'current';
}
