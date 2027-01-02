import React from 'react';
import { toast } from 'sonner';
import { Activity } from 'lucide-react';
import { useCookieConsent } from '@/contexts/CookieConsentContext';
import { getClarityProjectId, isSpeedInsightsEnabled } from '@/lib/telemetryConsent';
import { getGaMeasurementId } from '@/lib/googleAnalytics';
import { SettingsToggleRow } from './SettingsToggleRow';

/** Opt-in / opt-out for optional telemetry providers. */
export const TelemetryConsentSettings: React.FC = () => {
  const { telemetryAvailable, canUseTelemetry, setTelemetryConsent } = useCookieConsent();

  if (!telemetryAvailable) return null;

  const descriptions: string[] = [];
  if (getGaMeasurementId() !== null) {
    descriptions.push('Shares page-visit analytics (Google Analytics) so we can see how people find and use EquipQR.');
  }
  if (getClarityProjectId() !== null) {
    descriptions.push(
      'Shares masked session replays and usage heatmaps (Microsoft Clarity) so we can find and fix interface problems. Text and form fields are masked in your browser.',
    );
  }

  if (isSpeedInsightsEnabled()) {
    descriptions.push(
      'Vercel Speed Insights measures loading speed, responsiveness and layout stability on a sample of eligible pages starting with your next page load.',
    );
  }

  const handleChange = (enabled: boolean) => {
    if (!setTelemetryConsent(enabled)) return;
    toast.success(
      enabled
        ? 'Usage analytics enabled. Thank you for helping improve EquipQR.'
        : 'Usage analytics disabled',
    );
  };

  return (
    <div className="settings-card space-y-3 p-4 sm:p-6">
      <h2 className="font-semibold">On this browser</h2>
      <SettingsToggleRow
        id="telemetry-consent"
        label="Help improve EquipQR with usage analytics"
        description={descriptions.join(' ')}
        checked={canUseTelemetry}
        onCheckedChange={handleChange}
        icon={<Activity className="h-4 w-4" />}
      />
    </div>
  );
};
