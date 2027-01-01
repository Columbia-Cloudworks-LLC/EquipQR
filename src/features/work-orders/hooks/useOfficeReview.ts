import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrganization } from '@/contexts/OrganizationContext';
import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';
import { useAuth } from '@/hooks/useAuth';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { useUnifiedPermissions } from '@/hooks/useUnifiedPermissions';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { workOrders } from '@/lib/queryKeys';

export const OFFICE_PAGE_SIZE = 5;
export type ReviewAction = 'reviewed' | 'no_invoice' | 'sent_elsewhere' | 'clear_decision' | 'reopen_review';
type OfficeRow = Tables<'work_order_office_reviews'>;
export type OfficeJob = Pick<OfficeRow, 'has_pm' | 'completion_estimated' | 'invoice_linked' | 'invoice_status' |
  'invoice_sync_failed' | 'delivery_confirmed' | 'paperwork_state' | 'needs_review' | 'needs_delivery'> & {
  id: string; title: string; equipment_name: string; completed_at: string;
};
type OfficePage = { rows: OfficeJob[]; total: number; reviews: number; deliveries: number };
type SaveReview = { action: ReviewAction; key: string; note?: string };

export function useOfficeAccess() {
  const { currentOrganization: org, isLoading } = useOrganization();
  const { user } = useAuth();
  const { context } = useUnifiedPermissions();
  const online = useBrowserOnline();
  const allowed = !isLoading && user && org && org.userStatus === 'active' && !org.isSupportAccess &&
    isOrgAdminRole(org.userRole) && context?.userId === user.id && context.organizationId === org.id &&
    context.userRole === org.userRole;
  return { access: allowed ? { org: org.id, user: user.id } : undefined, online };
}

async function getOfficePage(org: string, page: number): Promise<OfficePage> {
  const first = (page - 1) * OFFICE_PAGE_SIZE;
  // The office view counts both tasks over the same set of jobs, before paging.
  // Leave references, reasons, reviewer names and revision keys on the detail read.
  const { data, count, error } = await supabase.from('work_order_office_reviews')
    .select(`id, title, equipment_name, has_pm, completed_at, completion_estimated,
      invoice_linked, invoice_status, invoice_sync_failed, delivery_confirmed, paperwork_state,
      needs_review, needs_delivery, needs_review_count, needs_delivery_count`, { count: 'exact' })
    .eq('organization_id', org)
    .eq('needs_attention', true)
    .order('completed_at', { ascending: true })
    .order('id', { ascending: true })
    .range(first, first + OFFICE_PAGE_SIZE - 1);
  if (page > 1 && (error?.code === 'PGRST103' || (!error && !data?.length))) {
    const current = await getOfficePage(org, 1);
    return { ...current, rows: [] };
  }
  if (error) throw error;
  if (!data || count == null) throw new Error('Completed jobs unavailable');
  const reviews = count ? data[0]?.needs_review_count : 0;
  const deliveries = count ? data[0]?.needs_delivery_count : 0;
  if (reviews == null || deliveries == null || reviews < 0 || deliveries < 0 ||
      reviews > count || deliveries > count || reviews + deliveries < count) {
    throw new Error('Incomplete office counts');
  }
  const rows = data.map((row): OfficeJob => {
    const { id, title, equipment_name, completed_at } = row;
    if (!id || !title || !equipment_name || !completed_at || row.needs_review == null || row.needs_delivery == null) {
      throw new Error('Incomplete office record');
    }
    return { ...row, id, title, equipment_name, completed_at };
  });
  return { rows, total: count, reviews, deliveries };
}

export const officeRefresh = {
  refetchOnMount: 'always',
  refetchOnWindowFocus: 'always',
  refetchOnReconnect: 'always',
  retry: false,
} as const;

// Both private queues share authorization, billing invalidation and the Dashboard timer.
export function useBillingQueue<T>(
  section: 'review' | 'payments', page: number, onDashboard: boolean,
  load: (org: string, page: number) => Promise<T>,
) {
  const { access, online } = useOfficeAccess();
  const enabled = online && !!access;
  const suffix = section === 'payments' ? ['payments', page] : [page];
  const query = useQuery({
    ...officeRefresh,
    queryKey: [...workOrders.billing(access?.org ?? 'unknown'), 'queue', access?.user, ...suffix],
    queryFn: () => {
      if (!access) throw new Error('Office access unavailable');
      return load(access.org, page);
    },
    enabled,
    refetchInterval: onDashboard ? false : 60_000,
  });
  return {
    data: enabled && !query.isError ? query.data : undefined,
    managedTeamsOnly: false,
    isPending: enabled && query.isPending,
    isError: enabled && query.isError,
    refetch: () => { if (enabled) void query.refetch(); },
  };
}

export function useOfficeQueue(page: number, onDashboard = false) {
  return useBillingQueue('review', page, onDashboard, getOfficePage);
}

export function useBillingMutationOptions(org: string) {
  const client = useQueryClient();
  return {
    onSettled: () => client.invalidateQueries({ queryKey: workOrders.billing(org) }),
    retry: false,
  };
}

export function useOfficeReview(org: string, job: string) {
  const mutationOptions = useBillingMutationOptions(org);
  const { access, online } = useOfficeAccess();
  const allowed = !!access && access.org === org && !!job;
  const enabled = online && allowed;
  const query = useQuery({
    ...officeRefresh,
    queryKey: [...workOrders.billing(org), 'job', access?.user, job],
    enabled,
    refetchInterval: 60_000,
    queryFn: async () => {
      if (!allowed) throw new Error('Office access unavailable');
      const { data, error } = await supabase.from('work_order_office_reviews')
        .select('*').eq('organization_id', org).eq('id', job).maybeSingle();
      if (error) throw error;
      if (data && (!data.review_key || data.needs_review == null || data.needs_delivery == null)) {
        throw new Error('Incomplete office review');
      }
      return data;
    },
  });
  const save = useMutation({
    ...mutationOptions,
    mutationFn: async ({ action, key, note }: SaveReview) => {
      if (!enabled || !navigator.onLine || query.isError || key !== query.data?.review_key) {
        throw new Error('Review unavailable');
      }
      const { data, error } = await supabase.rpc('record_work_order_office_review', {
        p_organization_id: org, p_work_order_id: job, p_review_key: key, p_action: action, p_note: note?.trim(),
      });
      if (error) throw error;
      return data;
    },
  });
  return { allowed, online, query, save };
}
