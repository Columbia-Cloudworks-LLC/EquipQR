import { useMutation, useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { workOrders } from '@/lib/queryKeys';
import { officeRefresh, useBillingMutationOptions, useBillingQueue, useOfficeAccess } from './useOfficeReview';

export const PAYMENT_PAGE_SIZE = 5;
export type Payment = Tables<'work_order_payment_follow_ups'>;
export type PaymentAction = 'schedule' | 'clear_check' | 'settle' | 'undo_settlement' | 'retract_delivery' | 'restore_delivery';
type SavePayment = { delivery: string; key: string; action: PaymentAction; note?: string; next?: string };
type PaymentJob = Pick<Payment, 'has_pm' | 'invoice_status' | 'invoice_due_date' | 'manual_delivery' | 'next_check_at' |
  'overdue' | 'due_today' | 'verify_first' | 'needs_check' | 'sort_at'> & {
    id: string; title: string; equipment_name: string; follow_up_id: string; delivery_number: number; delivery_count: number;
  };
type PaymentPage = { rows: PaymentJob[]; total: number; due: number; overdue: number; verify: number };

async function getPayments(org: string, page: number): Promise<PaymentPage> {
  const first = (page - 1) * PAYMENT_PAGE_SIZE;
  // Keep private notes, references and actor names on the detail read only.
  const { data, error, count } = await supabase.from('work_order_payment_follow_ups')
    .select(`id, title, equipment_name, follow_up_id, delivery_number, delivery_count, has_pm, invoice_status, invoice_due_date, manual_delivery,
      overdue, due_today, verify_first, needs_check, next_check_at, sort_at, check_count, overdue_count, verify_count`, { count: 'exact' })
    .eq('organization_id', org).eq('needs_attention', true)
    .order('sort_at', { ascending: true }).order('id', { ascending: true }).order('follow_up_id', { ascending: true })
    .range(first, first + PAYMENT_PAGE_SIZE - 1);
  if (page > 1 && (error?.code === 'PGRST103' || (!error && !data?.length))) {
    // A settled invoice can remove the last page. Re-read totals for the shared pager.
    const current = await getPayments(org, 1);
    return { ...current, rows: [] };
  }
  if (error) throw error;
  if (!data || count == null) throw new Error('Payment follow-up unavailable');
  const due = count ? data[0]?.check_count : 0;
  const overdue = count ? data[0]?.overdue_count : 0;
  const verify = count ? data[0]?.verify_count : 0;
  if (due == null || overdue == null || verify == null || Math.min(due, overdue, verify) < 0 ||
    Math.max(due, overdue, verify) > count) throw new Error('Incomplete payment counts');
  const rows = data.map((row): PaymentJob => {
    const { id, title, equipment_name, follow_up_id, delivery_number, delivery_count } = row;
    if (!id || !title || !equipment_name || !follow_up_id || !delivery_number || !delivery_count ||
      row.needs_check == null || row.verify_first == null) {
      throw new Error('Incomplete payment information');
    }
    return { ...row, id, title, equipment_name, follow_up_id, delivery_number, delivery_count };
  });
  return { rows, total: count, due, overdue, verify };
}

export function usePaymentQueue(page: number, onDashboard = false) {
  return useBillingQueue('payments', page, onDashboard, getPayments);
}

export function usePaymentFollowUp(org: string, job: string) {
  const mutationOptions = useBillingMutationOptions(org);
  const { access, online } = useOfficeAccess();
  const allowed = !!access && access.org === org && !!job;
  const enabled = allowed && online;
  const query = useQuery({
    ...officeRefresh,
    gcTime: 0,
    queryKey: [...workOrders.billing(org), 'job', access?.user, job, 'payments'],
    enabled,
    refetchInterval: 60_000,
    queryFn: async () => {
      if (!allowed) throw new Error('Office access unavailable');
      const { data, count, error } = await supabase.from('work_order_payment_follow_ups')
        .select('*', { count: 'exact' }).eq('organization_id', org).eq('id', job).order('delivery_number', { ascending: false });
      if (error) throw error;
      if (!data || data.length !== count || data.some(row =>
        !row.payment_key || !row.follow_up_id || !row.delivery_number || !row.delivery_count ||
        row.needs_attention == null || row.needs_check == null || row.verify_first == null || row.can_settle == null
      )) throw new Error('Incomplete payment details');
      return data;
    },
  });
  const save = useMutation({
    ...mutationOptions,
    gcTime: 0,
    networkMode: 'always',
    mutationFn: async ({ delivery, key, action, note, next }: SavePayment) => {
      const row = query.data?.find(item => item.follow_up_id === delivery);
      if (!enabled || !navigator.onLine || query.isError || !row || key !== row.payment_key ||
        (action === 'schedule' && !row.needs_attention) || (action === 'clear_check' && !row.next_check_at) ||
        (action === 'retract_delivery' && !row.can_retract) || (action === 'restore_delivery' && !row.retracted_at) ||
        (action === 'settle' && !row.can_settle) || (action === 'undo_settlement' && !row.settlement_reference)) {
        throw new Error('Review the current invoice first');
      }
      const { data, error } = await supabase.rpc('record_work_order_payment_follow_up', {
        p_organization_id: org, p_work_order_id: job, p_payment_key: key,
        p_action: action, p_note: note?.trim(), p_next_check_at: next,
      });
      if (error) throw error;
      return data;
    },
  });
  return { allowed, online, query, save };
}
