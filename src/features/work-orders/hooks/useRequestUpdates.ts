import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { workOrders } from '@/lib/queryKeys';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';

export type ShopUpdate = 'scheduled' | 'in_shop' | 'part_ordered' | 'waiting_for_part' | 'parts_received';
type Update = { milestone: ShopUpdate | 'viewed'; scheduledFor?: string };

export function useRequestUpdates(org: string, order: string, userId: string, recordView: boolean) {
  const client = useQueryClient();
  const online = useBrowserOnline();
  const key = ['request-updates', org, order, userId];
  const updates = useQuery({
    queryKey: key,
    enabled: online,
    queryFn: async () => {
      const query = supabase.from('work_order_milestones')
        .select('id, milestone, scheduled_for, created_at', { count: 'exact' })
        .eq('organization_id', org)
        .eq('work_order_id', order)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });
      const { data, count, error } = await query;
      if (error) throw error;
      // A busy parts history can push the current appointment past the API cap.
      const rows = [...data];
      while (count != null && rows.length < count) {
        const next = await query.range(rows.length, Math.min(count, rows.length + 500) - 1);
        if (next.error) throw next.error;
        if (!next.data.length) throw new Error('The update history changed. Refresh the work order.');
        rows.push(...next.data);
      }
      return rows;
    },
    refetchInterval: online ? 60_000 : false,
    refetchOnWindowFocus: true,
  });

  const write = async ({ milestone, scheduledFor }: Update) => {
    if (!navigator.onLine) throw new Error('Offline');
    const { data, error } = await supabase.rpc('record_work_order_milestone', {
      p_organization_id: org,
      p_work_order_id: order,
      p_milestone: milestone,
      p_scheduled_for: scheduledFor,
    });
    if (error) throw error;
    return data;
  };
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const view = useMutation({ mutationFn: write, onSuccess: refresh, retry: false });
  const share = useMutation({
    mutationFn: write,
    onSuccess: (_, update) => {
      if (update.milestone === 'scheduled' || update.milestone === 'in_shop') {
        void client.invalidateQueries({ queryKey: workOrders.planning(org) });
        void client.invalidateQueries({ queryKey: workOrders.teamBasedList(org) });
      } else if (update.milestone !== 'viewed') {
        void client.invalidateQueries({ queryKey: workOrders.followUp(org) });
      }
      return refresh();
    },
    retry: false,
  });
  const { mutate: markViewed, isIdle } = view;
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const change = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  const needsView = recordView && visible && online && updates.isSuccess &&
    !updates.data.some(row => row.milestone === 'viewed');
  useEffect(() => {
    if (!needsView || !isIdle) return;
    // Ignore background tabs, transient routes and React's discarded mount.
    const timer = window.setTimeout(() => {
      if (!document.hidden) markViewed({ milestone: 'viewed' });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [needsView, isIdle, markViewed]);

  return { updates, share, online, viewFailed: needsView && view.isError, retryView: view.reset };
}
