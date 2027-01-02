import React from 'react';
import type { useGoogleWorkspaceConnectionStatus } from '@/features/organization/hooks/useGoogleWorkspaceConnectionStatus';
import { Building2, ShieldCheck, Cloud, Gauge } from 'lucide-react';
import { cn } from '@/lib/utils';

const EXPORT_RATE_LIMIT_SUMMARY = '5 per minute, 50 per hour';

export interface ReportsStatusStripProps {
  organizationName: string;
  audience: 'admin' | 'scoped';
  workspace?: ReturnType<typeof useGoogleWorkspaceConnectionStatus>;
  className?: string;
}

export const ReportsStatusStrip: React.FC<ReportsStatusStripProps> = ({
  organizationName,
  audience,
  workspace,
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
        value={audience === 'admin' ? 'Organization exports' : 'Team work orders'}
      />
      {workspace && (
        <StatusItem
          icon={<Cloud className="h-3.5 w-3.5" aria-hidden />}
          label="Google Workspace"
          value={workspace.isLoading ? 'Checking…' : workspace.error || workspace.connectionStatus === null ? (
            <button type="button" className="min-h-10 underline" onClick={() => void workspace.refetch()}>
              Status unavailable · Retry
            </button>
          ) : workspace.isConnected ? (
            <span className="text-success">Connected</span>
          ) : (
            <span className="text-muted-foreground">Not connected</span>
          )}
        />
      )}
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
