import { FeatureFlags } from '@/lib/flags';
import type { QueryClient } from '@tanstack/react-query';
import { APP_VERSION } from '@/lib/version';
import { queryKinds, safeRoute } from '../../../../supabase/functions/_shared/ticket-data';
import { getRecentErrors } from './consoleErrorBuffer';

function browser() {
  const match = navigator.userAgent.match(/(?:Edg|Firefox|Chrome|Version)\/(\d{1,4})/g)?.at(-1);
  if (!match) return 'Other';
  return match.replace('Edg/', 'Edge/').replace('Version/', 'Safari/').replace('/', ' ');
}

export function collectSessionDiagnostics(
  organizationId: string | undefined,
  path: string,
  include: boolean,
  client: QueryClient,
) {
  return {
    appVersion: APP_VERSION,
    commit: typeof __REPORT_COMMIT__ === 'string' ? __REPORT_COMMIT__ : '',
    browser: browser(),
    currentUrl: safeRoute(path),
    screenSize: window.innerWidth + 'x' + window.innerHeight,
    organizationId,
    offlineQueue: include ? FeatureFlags.offlineQueue.enabled : undefined,
    recentErrors: include ? getRecentErrors() : [],
    failedQueries: include
      ? client
          .getQueryCache()
          .getAll()
          .filter((q) => q.state.status === 'error')
          .slice(-10)
          .map((q) => {
            const key = q.queryKey[0];
            return typeof key === 'string' && queryKinds.includes(key) ? key : 'other';
          })
      : [],
  };
}
export type SessionDiagnostics = ReturnType<typeof collectSessionDiagnostics>;
