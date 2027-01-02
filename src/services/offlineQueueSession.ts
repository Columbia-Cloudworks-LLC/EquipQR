import { supabase } from '@/integrations/supabase/client';
import { logger } from '@/utils/logger';

/** A refreshed session must still belong to the person who queued the write. */
export async function ensureActiveOfflineSession(expectedUserId: string): Promise<boolean> {
  try {
    const current = await supabase.auth.getSession();
    if (current.error) return false;
    if (current.data.session) return current.data.session.user?.id === expectedUserId;
    const refreshed = await supabase.auth.refreshSession();
    return !refreshed.error && refreshed.data?.session?.user?.id === expectedUserId;
  } catch {
    logger.error('Session unavailable during offline sync');
    return false;
  }
}
