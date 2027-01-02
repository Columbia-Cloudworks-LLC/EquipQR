import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { isOfflinePlaceholderId } from '@/services/offlineQueuePlaceholders';
import { useQueuedItems } from '@/features/offline-queue/hooks/useQueuedLookups';
import { queuedPartUseCosts } from '@/features/offline-queue/utils/queuedPartUse';
import { serviceText } from '../utils/fieldService';

const lines = z.array(z.object({
  id: z.string(), description: z.string(), quantity: z.number(), part: z.boolean(),
}));

export function FieldServiceLines({ workOrderId }: { workOrderId: string }) {
  const org = useOrganization().currentOrganization?.id;
  const user = useAuth().user?.id;
  const queued = queuedPartUseCosts(workOrderId, useQueuedItems());
  const unsynced = isOfflinePlaceholderId(workOrderId);
  const history = useQuery({
    queryKey: ['work-order-costs', workOrderId, 'service', org, user],
    enabled: Boolean(user && org && workOrderId && !unsynced),
    queryFn: async () => {
      if (!org) return [];
      const { data, error } = await supabase.rpc('work_order_service_lines', { p_org: org, p_job: workOrderId });
      if (error) throw error;
      return lines.parse(data);
    },
  });
  const saved = history.data ?? [];
  const pending = queued.filter(q => !saved.some(s => s.id === q.id)).map(q => ({
    id: q.id, description: q.description + ' (pending sync)', quantity: q.quantity, part: !!q.inventory_item_id,
  }));
  return (
    <>
      {history.isLoading && <p role="status">Loading service history…</p>}
      {(history.isError || history.isPaused) && <p role="status">Could not refresh service history.</p>}
      {(history.isSuccess || unsynced) && !saved.length && !pending.length && <p>No parts or labor recorded.</p>}
      <ul className="divide-y text-sm">
        {[...saved, ...pending].map(line => (
          <li key={line.id} className="flex justify-between gap-3 py-2">
            <span className="break-words min-w-0">{serviceText(line.description)}</span>
            <span className="shrink-0 tabular-nums">{line.part ? 'Qty ' : 'Hours '}{line.quantity}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
