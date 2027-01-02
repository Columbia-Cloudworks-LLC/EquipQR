import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import { sessionIdFromAccessToken } from './offlineSession';

const RECOVERY_KEY = 'equipqr:recovery-session';

// UI continuity only. The auth service validates every password update.
export function syncRecoverySession(event: AuthChangeEvent, session: Session | null): string | null {
  const recovering = event === 'PASSWORD_RECOVERY';
  const id = sessionIdFromAccessToken(session?.access_token);
  try {
    if (recovering && id) {
      sessionStorage.setItem(RECOVERY_KEY, id);
    } else if (event !== 'SIGNED_OUT' && id && sessionStorage.getItem(RECOVERY_KEY) === id) {
      return session?.user.id ?? null;
    } else {
      sessionStorage.removeItem(RECOVERY_KEY);
    }
  } catch {
    // The recovery event still works when this browser blocks tab storage.
  }
  return recovering ? session?.user.id ?? null : null;
}
