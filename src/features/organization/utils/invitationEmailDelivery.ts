import { supabase } from '@/integrations/supabase/client';

export async function sendInvitationEmail(invitationId: string): Promise<boolean> {
  const { data, error } = await supabase.functions.invoke<{ inApp?: boolean }>('send-invitation-email', { body: { invitationId } });
  if (error) throw error;
  return data?.inApp === true;
}
