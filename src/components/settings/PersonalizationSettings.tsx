import { isPreferenceStorageAllowed } from '@/lib/cookieConsent';
import SidebarSwatches from './SidebarSwatches';

import React from 'react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useSettings } from '@/contexts/useSettings';
import { timezoneOptionsFor } from '@/types/settings';

const PersonalizationSettings = () => {
  const { settings, updateSetting } = useSettings();

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
      <SidebarSwatches />
      {!isPreferenceStorageAllowed() && (
        <p className="text-sm text-muted-foreground sm:col-span-2">
          Your date and time choices apply in this tab. Allow preference storage to keep them after a reload.
        </p>
      )}
      <div className="space-y-2">
        <Label htmlFor="timezone" className="text-sm font-medium">Timezone</Label>
        <Select
          value={settings.timezone}
          onValueChange={(value: string) => updateSetting('timezone', value)}
        >
          <SelectTrigger id="timezone">
            <SelectValue placeholder="Select timezone" />
          </SelectTrigger>
          <SelectContent>
            {timezoneOptionsFor(settings.timezone).map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="dateFormat" className="text-sm font-medium">Date Format</Label>
        <Select
          value={settings.dateFormat}
          onValueChange={(value: 'MM/dd/yyyy' | 'dd/MM/yyyy' | 'yyyy-MM-dd' | 'MMM dd, yyyy') =>
            updateSetting('dateFormat', value)
          }
        >
          <SelectTrigger id="dateFormat">
            <SelectValue placeholder="Select date format" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="MM/dd/yyyy">01/15/2024</SelectItem>
            <SelectItem value="dd/MM/yyyy">15/01/2024</SelectItem>
            <SelectItem value="yyyy-MM-dd">2024-01-15</SelectItem>
            <SelectItem value="MMM dd, yyyy">Jan 15, 2024</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
};

export default PersonalizationSettings;
