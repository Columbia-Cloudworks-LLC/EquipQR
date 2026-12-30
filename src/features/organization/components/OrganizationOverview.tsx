import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ChevronRight,
  ClipboardCheck,
  FolderOpen,
  History,
  MapPin,
  Palette,
  Pencil,
  UsersRound,
  Warehouse,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { SessionOrganization } from '@/types/session';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useOrganizationAuditLog } from '@/hooks/useAuditLog';
import { useQuickBooksAccess } from '@/hooks/useQuickBooksAccess';
import { getConnectionStatus, isQuickBooksConfigured } from '@/services/quickbooks';
import { isGoogleWorkspaceConfigured } from '@/services/google-workspace/auth';
import { useGoogleWorkspaceConnectionStatus } from '../hooks/useGoogleWorkspaceConnectionStatus';
import { useGoogleWorkspaceExportDestination } from '../hooks/useGoogleWorkspaceExportDestination';
import { useDsrQueue } from '@/features/dsr/hooks/useDsrQueue';
import { GoogleWorkspaceMarkIcon } from '@/components/icons/GoogleWorkspaceMarkIcon';
import { QuickBooksMarkIcon } from '@/components/icons/QuickBooksMarkIcon';
import { orgLinks } from '@/components/settings/settingsRoutes';
import { resolveSidebarColor, sidebarColors } from '@/lib/sidebarColor';
import { Button } from '@/components/ui/button';

interface RowProps {
  to: string;
  icon: ReactNode;
  title: string;
  hint: string;
  value?: ReactNode;
}

function Row({ to, icon, title, hint, value }: RowProps) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3 px-3 py-4 first:rounded-t-xl last:rounded-b-xl hover:bg-muted focus-visible:ring-2 sm:px-5"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background" aria-hidden>
        {icon}
      </span>
      <div className="grid min-w-0 flex-1 gap-1 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-x-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold">{title}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>
        </div>
        {value && <div className="max-w-44 text-xs font-medium">{value}</div>}
      </div>
      <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}

function Heading({ title, to, action }: { title: string; to?: string; action?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {to && (
        <Link className="inline-flex items-center gap-1 text-xs font-semibold hover:underline" to={to}>
          {action}
          <ArrowRight size={14} aria-hidden />
        </Link>
      )}
    </div>
  );
}

function status(
  connected: boolean,
  pending: boolean,
  error: boolean,
  yes = 'Connected',
  no = 'Not connected',
) {
  if (error) return 'Unavailable';
  if (pending) return 'Checking…';
  if (!connected) return <span className="text-muted-foreground">{no}</span>;
  return <span className="rounded-full bg-success/10 px-2 py-1 font-semibold text-success">{yes}</span>;
}

function Connections({ id }: { id: string }) {
  const google = isGoogleWorkspaceConfigured();
  const workspace = useGoogleWorkspaceConnectionStatus({ organizationId: id, enabled: google });
  const drive = useGoogleWorkspaceExportDestination(id, google && workspace.isConnected);
  const access = useQuickBooksAccess(id);
  const quickBooks = isQuickBooksConfigured();
  const qb = useQuery({
    queryKey: ['quickbooks', 'connection', id],
    queryFn: () => getConnectionStatus(id),
    enabled: access.data === true && quickBooks,
    staleTime: 60_000,
  });

  return (
    <section>
      <Heading title="Connections" to={orgLinks.integrations} action="Manage" />
      <div className="settings-card divide-y">
        <Row
          to={orgLinks.integrations + '#workspace'}
          icon={<GoogleWorkspaceMarkIcon className="size-5" />}
          title="Google Workspace"
          hint={workspace.domain || 'Directory sync and member import'}
          value={
            google ? status(workspace.isConnected, workspace.isLoading, !!workspace.error) : 'Not configured'
          }
        />
        <Row
          to={orgLinks.integrations + '#drive'}
          icon={<FolderOpen size={18} />}
          title="Google Drive"
          hint={(workspace.isConnected && drive.destination?.display_name) || 'Work order export destination'}
          value={
            google
              ? status(
                  workspace.isConnected && !!drive.destination,
                  workspace.isLoading || drive.isLoadingDestination,
                  !!workspace.error || !!drive.destinationError,
                  'Folder set',
                  'No destination',
                )
              : 'Not configured'
          }
        />
        {access.data && (
          <Row
            to={orgLinks.integrations + '#quickbooks'}
            icon={<QuickBooksMarkIcon className="size-5" />}
            title="QuickBooks Online"
            hint="Export approved work orders"
            value={quickBooks ? status(!!qb.data?.isConnected, qb.isLoading, qb.isError) : 'Not configured'}
          />
        )}
      </div>
    </section>
  );
}

function PrivacyReview({ id }: { id: string }) {
  const queue = useDsrQueue(id);
  const active = queue.data?.filter(
    request => request.organization_id === id && !['completed', 'denied'].includes(request.status),
  );
  const count = active?.length ?? 0;
  const urgent = active?.some(
    request => request.sla_bucket === 'overdue' || request.sla_bucket === 'due_soon',
  );

  return (
    <section>
      <Heading title={count ? 'Needs review' : 'Data & privacy'} />
      <Link
        to={orgLinks.requests}
        className={'settings-card block space-y-2 p-5 hover:ring-1 ' + (count ? 'review' : '')}
      >
        <ClipboardCheck size={21} className={count ? 'text-warning' : 'text-muted-foreground'} aria-hidden />
        <div className="font-semibold">
          {queue.isError
            ? 'Queue unavailable'
            : queue.isLoading
              ? 'Checking requests…'
              : count
                ? count + (count === 1 ? ' privacy request' : ' privacy requests')
                : 'No open privacy requests'}
        </div>
        <p className="text-sm text-muted-foreground">
          {urgent
            ? 'Review upcoming or missed deadlines.'
            : 'Verify the requester before releasing any records.'}
        </p>
        <span className="inline-flex items-center gap-2 text-sm font-semibold">
          {count ? 'Review queue' : 'Open privacy requests'}
          <ArrowRight size={15} aria-hidden />
        </span>
      </Link>
    </section>
  );
}

function Activity({ id }: { id: string }) {
  const { formatDateTime } = useFormatTimestamp();
  const { data, isLoading, isError, isPaused } = useOrganizationAuditLog(id, undefined, { page: 1, pageSize: 3 });
  return (
    <section>
      <Heading title="Recent activity" to={orgLinks.audit} action="Audit log" />
      <div className="settings-card divide-y">
        {isError || !data?.data.length ? (
          <p className="p-5 text-sm text-muted-foreground">
            {isPaused ? 'Reconnect to load activity.' : isError ? 'Activity unavailable' : isLoading ? 'Loading activity…' : 'No activity recorded yet.'}
          </p>
        ) : (
          data.data.map(entry => (
            <Link
              key={entry.id}
              to={
                orgLinks.audit +
                '?' +
                new URLSearchParams({ entityType: entry.entity_type, entityId: entry.entity_id })
              }
              className="flex items-start gap-3 px-4 py-4 hover:bg-muted"
            >
              <History size={17} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />
              <div>
                <p className="text-sm font-semibold">
                  {entry.actionLabel} · {entry.entity_name || entry.entityTypeLabel}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {entry.actor_name || 'System'} · {formatDateTime(entry.created_at)}
                </p>
              </div>
            </Link>
          ))
        )}
      </div>
    </section>
  );
}

export function OrganizationOverview({ organization: org }: { organization: SessionOrganization }) {
  const color = resolveSidebarColor(null, org.backgroundColor);
  const colorName = sidebarColors.find(item => item.hex.toLowerCase() === color.toLowerCase())?.name ?? color;

  return (
    <div className="space-y-6">
      <section className="settings-hero settings-card p-5 sm:p-7">
        <div className="sm:w-[48%]">
          <span className="settings-eyebrow">Organization</span>
          <h1 className="text-3xl font-extrabold leading-tight xl:text-[2.6rem]">{org.name}</h1>
          <div className="my-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <Link to={orgLinks.members} className="inline-flex items-center gap-1 hover:underline">
              <UsersRound size={16} aria-hidden />
              {org.memberCount} {org.memberCount === 1 ? 'member' : 'members'}
            </Link>
            <span className="capitalize">{org.userRole}</span>
          </div>
          <Button asChild variant="outline" size="sm" className="bg-card">
            <Link to={orgLinks.edit}>
              <Pencil size={14} aria-hidden />
              Edit profile
            </Link>
          </Button>
        </div>
      </section>
      <div className="grid gap-6 md:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <section>
            <Heading title="Shop defaults" />
            <div className="settings-card divide-y">
              <Row
                to={orgLinks.inventory}
                icon={<Warehouse size={18} />}
                title="Inventory location"
                hint="Starting location for new stock"
                value={org.inventoryDefaultLocationName || org.inventoryDefaultLocationAddress || 'Not set'}
              />
              <Row
                to={orgLinks.color}
                icon={<Palette size={18} />}
                title="Sidebar color"
                hint="Default for people in this shop"
                value={
                  <span className="flex items-center gap-1.5">
                    <span
                      className="size-3 shrink-0 rounded-full border"
                      style={{ backgroundColor: color }}
                    />
                    {colorName}
                  </span>
                }
              />
              <Row
                to={orgLinks.gps}
                icon={<MapPin size={18} />}
                title="QR scan location"
                hint="Location collection for Fleet Map"
                value={status(org.scanLocationCollectionEnabled, false, false, 'On', 'Off')}
              />
            </div>
          </section>
          <Connections id={org.id} />
        </div>
        <div className="min-w-0 space-y-6">
          <PrivacyReview id={org.id} />
          <Activity id={org.id} />
        </div>
      </div>
    </div>
  );
}
