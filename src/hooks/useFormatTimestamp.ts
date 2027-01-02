import { useContext, useMemo } from 'react';

import { SettingsContext } from '@/contexts/settings-context';
import { useUserSettings } from '@/hooks/useUserSettings';
import { defaultUserSettings } from '@/types/settings';
import {
  formatDate,
  formatDateTime,
  formatForExport,
  formatIsoZulu,
  formatRelative,
  formatTime,
} from '@/utils/dateFormatter';

export function useFormatTimestamp(timeZoneOverride?: string) {
  const settingsContext = useContext(SettingsContext);
  const fallbackUserSettings = useUserSettings();
  const preferences = settingsContext?.settings ?? fallbackUserSettings.settings;
  const settings = useMemo(() => timeZoneOverride
    ? { ...preferences, timezone: timeZoneOverride }
    : preferences, [preferences, timeZoneOverride]);

  return useMemo(
    () => ({
      timeZone: settings?.timezone || defaultUserSettings.timezone,
      formatDate: (date: Date | string) => formatDate(date, settings),
      formatDateTime: (date: Date | string) => formatDateTime(date, settings),
      formatTime: (date: Date | string) => formatTime(date, settings),
      formatRelative: (date: Date | string) => formatRelative(date, settings),
      formatIsoZulu,
      formatForExport,
    }),
    [settings]
  );
}

