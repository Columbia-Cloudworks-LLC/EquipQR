import { LoadError } from '@/components/common/LoadError';
import React, { useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Users, ChevronRight } from 'lucide-react';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';
import {
  useUserTeamsForNotifications,
  useNotificationSettings,
  useUpdateNotificationSettings,
  type TeamAlertChange,
  type UserTeamForNotifications,
  type NotificationSetting
} from '@/hooks/useNotificationSettings';

const WORK_ORDER_STATUSES = [
  { value: 'submitted', label: 'Submitted' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'on_hold', label: 'On Hold' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'updates', label: 'Shop updates on my requests' },
];

interface TeamNotificationSettingProps {
  team: UserTeamForNotifications;
  setting: NotificationSetting | undefined;
  isSaving: boolean;
  onUpdate: (change: TeamAlertChange) => void;
}

const TeamNotificationSetting: React.FC<TeamNotificationSettingProps> = ({
  team,
  setting,
  isSaving,
  onUpdate
}) => {
  const [customizing, setCustomizing] = useState(false);
  const standard = !setting && team.has_access;
  const isEnabled = standard || (!!setting?.enabled && setting.statuses.length > 0);
  const selectedStatuses = setting?.statuses ?? (standard ? WORK_ORDER_STATUSES.map(status => status.value) : []);

  const scope = { organizationId: team.organization_id, teamId: team.team_id };
  const restoreStandard = () => {
    setCustomizing(false);
    if (setting) onUpdate({ ...scope, standard: true });
  };

  const handleEnabledChange = (enabled: boolean) => {
    if (enabled && !selectedStatuses.length) {
      restoreStandard();
      return;
    }
    onUpdate({ ...scope, enabled, statuses: setting?.statuses ?? [] });
  };

  const handleStatusChange = (status: string, checked: boolean) => {
    const newStatuses = checked
      ? [...selectedStatuses, status]
      : selectedStatuses.filter(s => s !== status);

    onUpdate({ ...scope, enabled: newStatuses.length > 0, statuses: newStatuses });
  };

  return (
    <Card className="mb-4">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 wrap-anywhere">
            <Users className="h-4 w-4" />
            <div>
              <CardTitle className="text-sm font-medium">{team.team_name}</CardTitle>
              <CardDescription className="text-xs">
                {team.organization_name} &bull; {team.user_role}
              </CardDescription>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              disabled={isSaving}
              checked={isEnabled}
              onCheckedChange={handleEnabledChange}
              aria-label={`Enable notifications for ${team.team_name}`}
            />
          </div>
        </div>
      </CardHeader>

      {standard && !customizing && (
        <CardContent className="space-y-2 pt-0 text-sm">
          <p>
            Standard alerts for your requests
            {team.user_role !== 'requestor' && ' and jobs assigned to you'}
            {['owner', 'admin', 'manager'].includes(team.user_role) && ', plus new submissions'}.
          </p>
          <button type="button" disabled={isSaving} className="font-medium text-primary underline"
            onClick={() => setCustomizing(true)}>Customize alerts</button>
        </CardContent>
      )}
      {isEnabled && (!standard || customizing) && (
        <CardContent className="pb-3 pt-0">
          <div className="space-y-2">
            <p className="text-sm font-medium text-muted-foreground mb-3">
              {team.user_role === 'requestor'
                ? 'Choose changes on your own requests.'
                : 'Custom choices replace standard alerts and apply to jobs across this team.'}
              {' '}Shop updates include views, visits and parts on your own requests. Clearing the last choice turns off team alerts.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {WORK_ORDER_STATUSES.map((status) => (
                <div key={status.value} className="flex items-center space-x-2">
                  <Checkbox
                    id={`${team.team_id}-${status.value}`}
                    disabled={isSaving}
                    checked={selectedStatuses.includes(status.value)}
                    onCheckedChange={(checked) =>
                      handleStatusChange(status.value, checked === true)
                    }
                  />
                  <label
                    htmlFor={`${team.team_id}-${status.value}`}
                    className="text-sm leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                  >
                    {status.label}
                  </label>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      )}
      {(setting || customizing) && (
        <CardContent className="space-y-2 pt-0 text-sm">
          {!isEnabled && (
            <p className="text-muted-foreground">
              {selectedStatuses.length > 0
                ? 'Turn alerts back on to resume your saved choices.'
                : 'Turn alerts back on to receive standard alerts for your role.'}
            </p>
          )}
          {(isEnabled || selectedStatuses.length > 0) && (
            <button type="button" disabled={isSaving} className="font-medium text-primary underline"
              onClick={restoreStandard}>
              {setting ? 'Restore standard alerts' : 'Keep standard alerts'}
            </button>
          )}
        </CardContent>
      )}
    </Card>
  );
};

const NotificationSettings: React.FC = () => {
  const { data: userTeams = [], isLoading: teamsLoading, isError: teamsError, refetch: retryTeams } = useUserTeamsForNotifications();
  const { data: notificationSettings = [], isLoading: settingsLoading, isError: settingsError, refetch: retrySettings } = useNotificationSettings();
  const updateSettingsMutation = useUpdateNotificationSettings();

  const teamsByOrganization = useMemo(() => {
    const groups: Record<string, UserTeamForNotifications[]> = {};
    userTeams.forEach(team => {
      if (!groups[team.organization_id]) {
        groups[team.organization_id] = [];
      }
      groups[team.organization_id].push(team);
    });
    return groups;
  }, [userTeams]);

  const settingsMap = useMemo(() => {
    const map: Record<string, NotificationSetting> = {};
    notificationSettings.forEach(setting => {
      map[`${setting.organization_id}-${setting.team_id}`] = setting;
    });
    return map;
  }, [notificationSettings]);

  const enabledTeamsCount = userTeams.filter(team => {
    const setting = settingsMap[`${team.organization_id}-${team.team_id}`];
    return setting ? setting.enabled && setting.statuses.length > 0 : team.has_access;
  }).length;

  if (teamsLoading || settingsLoading) {
    return <div className="h-32 bg-muted animate-pulse rounded" />;
  }

  if (teamsError) return <LoadError label="your teams" retry={retryTeams} />;
  if (settingsError) return <LoadError label="notification preferences" retry={retrySettings} />;

  if (userTeams.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <Users className="h-12 w-12 mx-auto mb-4 opacity-50" />
        <p>No teams with notification settings</p>
        <p className="text-sm mt-2">
          Members with only Viewer access do not receive work order alerts.
          Owners, admins, team managers, technicians and requestors can choose alerts for their teams.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Check the bell for new requests and updates, including overnight submissions. For urgent work, call the shop.
        The bell does not guarantee a phone alert, email or text.
      </p>
      {enabledTeamsCount > 0 && (
        <Badge variant="secondary">{enabledTeamsCount} team{enabledTeamsCount !== 1 ? 's' : ''} enabled</Badge>
      )}

      {Object.entries(teamsByOrganization).map(([orgId, teams]) => (
        <div key={orgId}>
          <h3 className="font-medium text-xs text-muted-foreground mb-3 uppercase tracking-wide">
            {teams[0]?.organization_name}
          </h3>
          {(['membership', 'organization'] as const).map(source => {
            const group = teams.filter(team =>
              (team.user_role === 'owner' || team.user_role === 'admin') === (source === 'organization'),
            );
            if (!group.length) return null;
            return (
              <section key={source} className="mb-4 space-y-3">
                <h4 className="text-sm font-medium">
                  {source === 'membership' ? 'Teams you belong to' : 'Available through your organization role'} ({group.length})
                </h4>
                {group.map(team => (
                  <TeamNotificationSetting
                    key={team.team_id}
                    team={team}
                    setting={settingsMap[`${team.organization_id}-${team.team_id}`]}
                    isSaving={updateSettingsMutation.isPending}
                    onUpdate={updateSettingsMutation.mutate}
                  />
                ))}
              </section>
            );
          })}
        </div>
      ))}

      <Collapsible>
        <CollapsibleTrigger className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors group">
          <ChevronRight className="h-4 w-4 transition-transform group-data-[state=open]:rotate-90" />
          How notifications work
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="mt-2 pl-6 border-l-2 border-muted text-xs text-muted-foreground space-y-1">
            <p>Standard alerts go to owners, admins and team managers for new requests, including PM. Assignments alert the person taking the job.</p>
            <p>Requestors can follow their own jobs. You won’t get alerts for your own actions. Saved team choices take priority.</p>
            <p>After a device syncs, the bell shows new alerts. You can still check a work order when alerts are off.</p>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
};

export default NotificationSettings;
