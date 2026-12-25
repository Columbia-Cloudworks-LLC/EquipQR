import { beginSubmission } from '@/utils/replayKey';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { tickets } from '@/lib/queryKeys';
import type { SessionDiagnostics } from '../utils/sessionDiagnostics';

interface SubmitTicketPayload {
  title: string;
  description: string;
  metadata: SessionDiagnostics;
}

interface SubmitTicketResponse {
  success: boolean;
  ticketId: string;
}

/**
 * Mutation hook for submitting in-app bug reports.
 * Invokes the create-ticket edge function which creates a GitHub issue
 * and inserts a record in the tickets table.
 */
export function useSubmitTicket() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: SubmitTicketPayload): Promise<SubmitTicketResponse> => {
      const submission = beginSubmission(['ticket', payload.title, payload.description]);
      const { data, error } = await supabase.functions.invoke('create-ticket', {
        body: { ...payload, requestId: submission.requestId },
      });

      if (error) {
        throw new Error(error.message || 'Failed to submit ticket');
      }

      // supabase.functions.invoke returns data as parsed JSON
      const result = data as SubmitTicketResponse;

      if (!result?.success) {
        throw new Error('Failed to submit ticket');
      }

      submission.acknowledge();
      return result;
    },
    onSuccess: () => {
      // Invalidate the My Tickets query so the new ticket appears immediately
      queryClient.invalidateQueries({ queryKey: tickets.mine() });
    },
  });
}
