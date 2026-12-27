import { useEffect, useState } from 'react';
import { useCookieConsent } from '@/contexts/CookieConsentContext';
import { getTelemetryConsentDecision, isSpeedInsightsEnabled } from '@/lib/telemetryConsent';

// Exact, authored pages only. Never send auth, invitations, QR links, record IDs,
// searches, or fragments (including credentials returned from sign-in).
const pages = new Set([
  '/', '/landing', '/solutions/repair-shops', '/security', '/right-to-repair',
  '/features/pm-templates', '/features/inventory', '/features/part-lookup-alternates',
  '/features/qr-code-integration', '/features/google-workspace', '/features/quickbooks',
  '/features/work-order-management', '/features/team-collaboration',
  '/features/fleet-visualization', '/features/customer-crm', '/features/mobile-first-design',
  '/dashboard', '/dashboard/equipment', '/dashboard/work-orders', '/dashboard/teams',
  '/dashboard/inventory', '/dashboard/reports', '/dashboard/pm-templates',
]);

function eligible(): boolean {
  return isSpeedInsightsEnabled() && pages.has(location.pathname) &&
    !location.search && !location.hash && getTelemetryConsentDecision() === 'accepted';
}

export function SpeedInsightsTelemetry() {
  const { canUseTelemetry } = useCookieConsent();
  // Web Vitals can include the start of the document. A new acceptance should
  // only measure subsequent page loads, never the activity preceding consent.
  const [eligibleAtStart] = useState(() => canUseTelemetry && eligible());

  useEffect(() => {
    if (!eligibleAtStart || !canUseTelemetry || !eligible()) return;
    let active = true;
    void import('@vercel/speed-insights').then(({ injectSpeedInsights }) => {
      if (!active || !eligible()) return;
      injectSpeedInsights({
        sampleRate: 0.25,
        beforeSend(event) {
          // The vendor script can outlive this component and a route or consent change.
          if (!active || !eligible() || (event.route && !pages.has(event.route))) return null;
          try {
            const url = new URL(event.url);
            if (url.origin !== location.origin || !pages.has(url.pathname) || url.search || url.hash) {
              return null;
            }
            return { ...event, url: url.origin + url.pathname };
          } catch {
            return null;
          }
        },
      });
    }).catch(() => { /* An unavailable metrics script must not interrupt the app. */ });
    return () => { active = false; };
  }, [canUseTelemetry, eligibleAtStart]);

  return null;
}
