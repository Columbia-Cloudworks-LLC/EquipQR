import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';

// An OAuth round trip replaces router state. Retain only a short-lived display
// hint in this tab. Connection status and access still come from the server.
const key = 'equipqr:workspace-reconnect';
const lifetime = 15 * 60 * 1000;

function readHint(userId: string, organizationId: string) {
  try {
    const hint = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (hint?.userId === userId && hint.organizationId === organizationId &&
        hint.expiresAt > Date.now() && typeof hint.domain === 'string') {
      return { domain: hint.domain };
    }
  } catch {
    // Blocked or invalid storage must never prevent a connection.
  }
  return null;
}

export function useWorkspaceReconnect(organizationId: string | undefined, connected: boolean) {
  const { user } = useAuth();
  const userId = user?.id;
  const state = useLocation().state?.workspaceReconnect;
  const domain = state?.organizationId === organizationId && typeof state?.domain === 'string'
    ? state.domain : undefined;

  useEffect(() => {
    if (!userId || !organizationId) return;
    try {
      if (connected) {
        if (readHint(userId, organizationId)) sessionStorage.removeItem(key);
      } else if (domain) {
        sessionStorage.setItem(key, JSON.stringify({
          userId, organizationId, domain, expiresAt: Date.now() + lifetime,
        }));
      }
    } catch {
      // Keep the immediate disconnect guidance if session storage is blocked.
    }
  }, [userId, organizationId, connected, domain]);

  if (connected || !userId || !organizationId) return null;
  return state?.organizationId === organizationId ? { domain } : readHint(userId, organizationId);
}
