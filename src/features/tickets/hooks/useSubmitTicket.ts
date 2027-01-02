import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { tickets } from '@/lib/queryKeys';
import type { SessionDiagnostics } from '../utils/sessionDiagnostics';
import type { Replay } from '../../../../supabase/functions/_shared/ticket-data';

interface SubmitTicketPayload {
  requestId: string;
  description: string;
  metadata: SessionDiagnostics;
  includeDiagnostics: boolean;
  includeScreenshot: boolean;
  includeReplay: boolean;
  evidence: { screenshot?: string; replay?: Replay };
}

export function useSubmitTicket() {
  const client = useQueryClient();
  return useMutation({
    retry: false,
    gcTime: 0,
    networkMode: 'always',
    mutationFn: async (payload: SubmitTicketPayload): Promise<{ ticketId: string }> => {
      const { data, error } = await supabase.functions.invoke('create-ticket', { body: payload });
      if (error?.context instanceof Response) {
        if (error.context.status === 429) {
          const result = await error.context.json().catch(() => ({}));
          const retryAt = new Date(result?.retryAt);
          const time = Number.isNaN(retryAt.getTime())
            ? 'in an hour'
            : 'at ' + retryAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
          throw new Error('You can send one report per hour. Try again ' + time + '.');
        }
        if (error.context.status === 413 || error.context.status === 400) {
          throw new Error('Check your description or remove an attachment and try again.');
        }
      }
      if (error || !data?.success || typeof data.ticketId !== 'string') {
        throw new Error(
          'Couldn\u2019t confirm receipt. Your draft is here. Check your connection and try again.',
        );
      }
      return { ticketId: data.ticketId };
    },
    onSuccess: () => void client.invalidateQueries({ queryKey: tickets.mine() }),
  });
}
