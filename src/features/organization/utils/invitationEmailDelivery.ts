import { supabase } from '@/integrations/supabase/client';

export async function sendInvitationEmail(invitationId: string): Promise<void> {
  const { error } = await supabase.functions.invoke('send-invitation-email', { body: { invitationId } });
  if (error) throw error;
}
