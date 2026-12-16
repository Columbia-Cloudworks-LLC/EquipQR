import React from 'react';
import { Building2, ShieldCheck, Cloud, Gauge } from 'lucide-react';
import { cn } from '@/lib/utils';

const EXPORT_RATE_LIMIT_SUMMARY = '5 per minute, 50 per hour';

export interface ReportsStatusStripProps {
  organizationName: string;
  canExport: boolean;
  isGoogleWorkspaceConnected: boolean;
  className?: string;
}

/**
 * Compact mission-control status strip for the Fleet Export Console.
 */
export const ReportsStatusStrip: React.FC<ReportsStatusStripProps> = ({
  organizationName,
  canExport,
  isGoogleWorkspaceConnected,
  className,
}) => {
  return (
    <div
      className={cn(
        'flex flex-wrap gap-x-8 gap-y-3 border-y py-4',
        className,
      )}
      aria-label="Export console status"
    >
      <StatusItem
        icon={<Building2 className="h-3.5 w-3.5" aria-hidden />}
        label="Organization"
        value={organizationName}
      />
      <StatusItem
        icon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden />}
        label="Export access"
        value={
          canExport ? (
            <span>
              Owner / Admin
            </span>
          ) : (
            <span className="text-muted-foreground">Restricted</span>
          )
        }
      />
      <StatusItem
        icon={<Cloud className="h-3.5 w-3.5" aria-hidden />}
        label="Google Workspace"
        value={
          isGoogleWorkspaceConnected ? (
            <span className="text-success">
              Connected
            </span>
          ) : (
            <span className="text-muted-foreground">Not connected</span>
          )
        }
      />
      <StatusItem
        icon={<Gauge className="h-3.5 w-3.5" aria-hidden />}
        label="Rate limit"
        value={
          <span className="font-tabular text-xs text-muted-foreground">
            {EXPORT_RATE_LIMIT_SUMMARY}
          </span>
        }
      />
    </div>
  );
};

interface StatusItemProps {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}

const StatusItem: React.FC<StatusItemProps> = ({ icon, label, value }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
      {icon}
      <span>{label}</span>
    </div>
    <div className="truncate text-sm font-medium">{value}</div>
  </div>
);
