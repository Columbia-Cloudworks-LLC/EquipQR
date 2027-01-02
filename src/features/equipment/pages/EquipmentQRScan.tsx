import { VideoGuideLink } from '@/components/support/VideoGuideLink';
import { RentalLink } from '@/features/rentals/RentalLink';
import { EquipmentManuals } from '@/features/equipment/manuals/EquipmentManuals';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, Clock, Forklift, MapPin, WifiOff } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import EquipQRIcon from '@/components/ui/EquipQRIcon';
import { savePendingRedirect } from '@/utils/redirectValidation';
import { useAuth } from '@/hooks/useAuth';
import { useSimpleOrganizationSafe } from '@/hooks/useSimpleOrganization';
import { useSession } from '@/hooks/useSession';
import {
  mergeAllowedOrganizationIds,
  resolveValidatedOrganizationId,
} from '@/utils/trustedOrganizationScope';
import { persistDashboardOrganizationSelection } from '@/utils/organizationSelection';
import type { Database } from '@/integrations/supabase/types';
import type { Role } from '@/types/permissions';
import QrPageLoadingShell from '@/features/equipment/components/qr/QrPageLoadingShell';
import {
  fetchEquipmentQRPayload,
  resolveEquipmentQRDisplayImageUrl,
  userLimitsSensitivePi,
  insertScan,
  type EquipmentQRPayload,
} from '@/features/equipment/services/equipmentQRPermissions';
import { recordScanFollowUpEvent } from '@/features/equipment/services/scanFollowUpEventService';
import { logger } from '@/utils/logger';
import { useLatestCompletedPMDetails } from '@/features/pm-templates/hooks/usePMData';
import EquipmentQRLastPMCard from '@/features/equipment/components/qr/EquipmentQRLastPMCard';
import EquipmentQROpenWorkOrders from '@/features/equipment/components/qr/EquipmentQROpenWorkOrders';
import { EquipmentServiceSummaryBadge } from '@/features/equipment/components/EquipmentServiceSummaryBadge';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { useEquipmentById, useEquipmentSummaries } from '@/features/equipment/hooks/useEquipment';
import { setActivePersistenceScope } from '@/lib/queryPersistence';
import {
  queueOfflineScan,
  readPendingQRWorkingHours,
} from '@/features/equipment/services/equipmentQRActionService';
import { OFFLINE_QUEUE_CHANGED_EVENT, subscribeToQueueStorage } from '@/services/offlineQueueService';
import {
  OfflineQueueProviderForOrganization,
  useOfflineQueueOptional,
} from '@/contexts/OfflineQueueContext';
import { OFFLINE_QUEUE_ENABLED } from '@/lib/flags';
import {
  readRememberedTeamMemberships,
  useOfflineEquipmentDownload,
  useRememberTeamMemberships,
} from '@/features/offline-queue/hooks/useOfflineEquipmentDownload';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';

type EquipmentStatus = Database['public']['Enums']['equipment_status'];

const PRODUCTION_URL = 'https://equipqr.app';
const EquipmentQRQuickActions = lazy(() => import('@/features/equipment/components/qr/EquipmentQRQuickActions'));

type ScanStatus = 'idle' | 'logging' | 'logged' | 'saved-offline' | 'failed';

function getStatusClasses(status: EquipmentStatus): string {
  switch (status) {
    case 'active':
      return 'border-success/30 bg-success/20 text-success';
    case 'maintenance':
      return 'border-warning/30 bg-warning/20 text-warning';
    case 'inactive':
      return 'border-border bg-muted text-muted-foreground';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

const OFFLINE_LOOKUP_MESSAGE = 'No connection';

/** The live lookup failed because the server could not be reached, not because it said no. */
function isConnectivityError(message: string | null, isOnline: boolean): boolean {
  if (!message) return false;
  if (!isOnline) return true;
  return /failed to fetch|load failed|networkerror|network request failed/i.test(message);
}

function getStatusLabel(status: EquipmentStatus): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, char => char.toUpperCase());
}

/**
 * Runs the offline queue for the scanned equipment's organization on this
 * page, so work saved here with no signal syncs from here when it returns.
 */
function QrOfflineQueue({
  organizationId,
  children,
}: {
  organizationId: string;
  children: React.ReactNode;
}): React.JSX.Element {
  if (!OFFLINE_QUEUE_ENABLED) return <>{children}</>;
  return (
    <OfflineQueueProviderForOrganization organizationId={organizationId}>
      {children}
    </OfflineQueueProviderForOrganization>
  );
}

/** Tells the technician how much is still waiting on this device. */
function QrPendingSyncNotice(): React.JSX.Element | null {
  const queue = useOfflineQueueOptional();
  if (!queue || (queue.pendingCount === 0 && queue.failedCount === 0)) return null;

  const waiting = queue.pendingCount;
  return (
    <div className="rounded-lg border bg-muted/40 p-3 text-sm" role="status">
      {queue.isSyncing ? (
        <p className="font-medium">Syncing saved changes...</p>
      ) : waiting > 0 ? (
        <p className="font-medium">
          {waiting} {waiting === 1 ? 'change' : 'changes'} saved on this device, waiting to sync
        </p>
      ) : null}
      {queue.failedCount > 0 ? (
        <p className="mt-1 text-destructive">
          {queue.failedCount} {queue.failedCount === 1 ? 'change' : 'changes'} could not sync. Open
          the dashboard to review.
        </p>
      ) : null}
    </div>
  );
}

type EquipmentQRScanProps = {
  resolved?: { equipmentId: string; organizationId: string };
};

const EquipmentQRScan = ({ resolved }: EquipmentQRScanProps): React.JSX.Element => {
  const { user } = useAuth();
  const { equipmentId } = useParams();
  const [params] = useSearchParams();
  const identity = [user?.id, resolved?.equipmentId ?? equipmentId, resolved?.organizationId ?? params.get('org'), params.get('source')];
  return <EquipmentQRRecord key={JSON.stringify(identity)} resolved={resolved} />;
};

const EquipmentQRRecord = ({ resolved }: EquipmentQRScanProps): React.JSX.Element => {
  const { equipmentId: stickerId } = useParams<{ equipmentId: string }>();
  const [searchParams] = useSearchParams();
  const photoLookup = searchParams.get('source') === 'upload';
  const equipmentId = resolved?.equipmentId ?? stickerId;
  const orgIdFromUrl = resolved?.organizationId ?? searchParams.get('org') ?? undefined;
  const { user, isLoading: authLoading } = useAuth();
  const orgContext = useSimpleOrganizationSafe();
  const currentOrganization = orgContext?.currentOrganization ?? null;
  const organizationId = orgContext?.organizationId ?? null;
  const organizations = orgContext?.organizations ?? [];
  const { sessionData } = useSession();
  const { getUserTeamIds, isLoading: teamsLoading } = useTeamMembership();
  const isOnline = useBrowserOnline();
  const allowedOrgIds = mergeAllowedOrganizationIds(
    organizations.map((org) => org.id),
    sessionData?.organizations?.map((org) => org.id) ?? [],
  );
  // The QR link names the organization the equipment belongs to; prefer it
  // (when the user is a member) so saved offline data is read from the right
  // organization even if another one was open last.
  const cacheOrgId =
    orgIdFromUrl && allowedOrgIds.includes(orgIdFromUrl)
      ? orgIdFromUrl
      : resolveValidatedOrganizationId({
          currentOrganizationId: currentOrganization?.id,
          sessionOrganizationId: sessionData?.currentOrganizationId,
          persistedOrganizationId: organizationId,
          allowedOrganizationIds: allowedOrgIds,
        });
  // This route has no organization provider, so the role comes from the
  // session's organization list. It must match what the dashboard uses or the
  // saved equipment would be looked up under a different cache entry.
  const cacheOrganization = sessionData?.organizations?.find((org) => org.id === cacheOrgId) ?? null;
  const cacheUserRole = currentOrganization?.userRole ?? cacheOrganization?.userRole;
  const isOrgAdmin = isOrgAdminRole(cacheUserRole);
  const teamsReady = isOrgAdmin || !teamsLoading;
  // The session's team memberships belong to the organization that was open
  // last. For a QR code from another organization, use the team ids saved the
  // last time that organization was open, or its saved equipment is not found.
  const sessionCoversCacheOrg = !!cacheOrgId && sessionData?.currentOrganizationId === cacheOrgId;
  const rememberedTeamMemberships = useMemo(
    () => (user?.id && cacheOrgId ? readRememberedTeamMemberships(user.id, cacheOrgId) : null),
    [user?.id, cacheOrgId],
  );
  useRememberTeamMemberships(
    user?.id,
    cacheOrgId ?? undefined,
    sessionCoversCacheOrg && !teamsLoading ? sessionData?.teamMemberships : undefined,
  );
  const sessionTeamIds = getUserTeamIds();
  const cacheUserTeamIds = isOrgAdmin
    ? undefined
    : sessionCoversCacheOrg
      ? sessionTeamIds
      : rememberedTeamMemberships?.map((membership) => membership.teamId);
  const { data: cachedEquipment } = useEquipmentById(cacheOrgId, equipmentId, {
    userTeamIds: cacheUserTeamIds,
    isOrgAdmin,
    enabled: teamsReady,
  });
  // Never fetched from here: this only reads the copy the equipment list
  // saved, so any machine the user could see in the list opens offline, not
  // just the ones whose record they happened to open before.
  const { data: cachedSummaries } = useEquipmentSummaries(cacheOrgId ?? undefined, {
    userTeamIds: cacheUserTeamIds,
    isOrgAdmin,
    enabled: false,
  });

  useEffect(() => {
    if (user?.id && cacheOrgId) {
      setActivePersistenceScope({ userId: user.id, orgId: cacheOrgId });
    }
  }, [user?.id, cacheOrgId]);

  useOfflineEquipmentDownload(user?.id, cacheOrgId ?? undefined, {
    userTeamIds: cacheUserTeamIds,
    isOrgAdmin,
    // Downloading needs the right team ids, which only the open organization has.
    enabled: teamsReady && (isOrgAdmin || sessionCoversCacheOrg),
  });
  const [accessDenied, setAccessDenied] = useState(false);
  const [payload, setPayload] = useState<EquipmentQRPayload | null>(null);
  const latestPmQuery = useLatestCompletedPMDetails(
    payload?.equipment.id,
    payload?.organization.id
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scanStatus, setScanStatus] = useState<ScanStatus>('idle');
  const [scanId, setScanId] = useState<string | null>(null);
  const [showQuickActions, setShowQuickActions] = useState(false);
  const [heroImageFailed, setHeroImageFailed] = useState(false);
  const [heroImageUrl, setHeroImageUrl] = useState<string | null>(null);
  /** Bumps after each successful `fetchEquipmentQRPayload` so hero resolution retries on refetch even when ids + image reference are unchanged (e.g. after org switch). Local `setPayload` merges skip this bump. */
  const [payloadLoadGeneration, setPayloadLoadGeneration] = useState(0);
  const scanStartedRef = useRef(false);
  /** Hours entered on this page with no connection, so the page shows what was just saved. */
  const [offlineWorkingHours, setOfflineWorkingHours] = useState<number | null>(null);

  // An hours reading saved here earlier and not synced yet must still show
  // after the page is reopened, or the next update would start from the old
  // downloaded value and lower the reading when both sync. It is kept once
  // the reading has synced too: the equipment details on this page were
  // loaded before that and still hold the older value. Only a lookup made
  // with nothing waiting to sync replaces it (see the lookup effect).
  const userId = user?.id;
  useEffect(() => {
    if (!userId || !cacheOrgId || !equipmentId) return;
    const readPending = () => {
      const pending = readPendingQRWorkingHours(userId, cacheOrgId, equipmentId);
      if (pending !== null) setOfflineWorkingHours(pending);
    };
    readPending();
    window.addEventListener(OFFLINE_QUEUE_CHANGED_EVENT, readPending);
    const unsubscribe = subscribeToQueueStorage(userId, cacheOrgId, readPending);
    return () => {
      unsubscribe();
      window.removeEventListener(OFFLINE_QUEUE_CHANGED_EVENT, readPending);
    };
  }, [userId, cacheOrgId, equipmentId]);

  useEffect(() => {
    if (authLoading) return;
    if (user || !equipmentId) return;

    const orgParam = orgIdFromUrl ? `&org=${encodeURIComponent(orgIdFromUrl)}` : '';
    const destination = `/qr/equipment/${equipmentId}?qr=true${orgParam}${photoLookup ? '&source=upload' : ''}`;
    const saved = savePendingRedirect(destination);
    window.location.replace(saved ? '/auth?tab=signin' : '/auth?tab=signin&next=' + encodeURIComponent(destination));
  }, [authLoading, equipmentId, user, orgIdFromUrl, photoLookup]);

  useEffect(() => {
    if (authLoading || !user || !equipmentId) return;

    // With no connection the lookup can only fail, and the client retries for
    // several seconds before it does. Go straight to the saved details; this
    // effect runs again when the connection returns.
    if (!isOnline) {
      setError(OFFLINE_LOOKUP_MESSAGE);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    fetchEquipmentQRPayload(equipmentId, orgIdFromUrl)
      .then(result => {
        if (!cancelled) {
          setAccessDenied(false);
          setPayload(result);
          setPayloadLoadGeneration(g => g + 1);
          // With nothing waiting to sync the server's reading is the latest.
          const organizationIdForQueue = result.organization.id;
          if (readPendingQRWorkingHours(user.id, organizationIdForQueue, equipmentId) === null) {
            setOfflineWorkingHours(null);
          }
        }
      })
      .catch(loadError => {
        if (!cancelled) {
          const message = loadError instanceof Error ? loadError.message : 'Unable to load equipment';
          setError(message);
          // Only a lost connection may keep showing what was loaded before. If
          // the server answered and said no (access removed, equipment gone),
          // the earlier details and their actions must go.
          if (!isConnectivityError(message, true)) {
            setAccessDenied(true);
            setPayload(null);
          }
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, equipmentId, user, orgIdFromUrl, isOnline]);

  const heroEquipmentId = payload?.equipment.id;
  const heroOrganizationId = payload?.organization.id;
  const heroStoredRef = payload?.equipment.imageReference ?? null;

  useEffect(() => {
    if (
      heroEquipmentId == null ||
      heroOrganizationId == null ||
      heroStoredRef == null ||
      !heroStoredRef.trim()
    ) {
      setHeroImageUrl(null);
      setHeroImageFailed(false);
      return;
    }

    const stored = heroStoredRef.trim();
    let cancelled = false;
    setHeroImageFailed(false);
    setHeroImageUrl(null);

    void resolveEquipmentQRDisplayImageUrl({
      equipmentId: heroEquipmentId,
      organizationId: heroOrganizationId,
      stored,
    })
      .then((url) => {
        if (!cancelled) setHeroImageUrl(url);
      })
      .catch(() => {
        if (!cancelled) setHeroImageUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [heroStoredRef, heroEquipmentId, heroOrganizationId, payloadLoadGeneration]);

  // With no connection the live lookup cannot succeed. Show what this device
  // saved the last time it was online instead of an error.
  const offlinePayload = useMemo((): EquipmentQRPayload | null => {
    if (accessDenied || (orgIdFromUrl && orgIdFromUrl !== cacheOrgId)) return null;
    if (payload || !equipmentId || !cacheOrgId || !cacheOrganization || !cacheUserRole) return null;
    if (!isConnectivityError(error, isOnline)) return null;

    const saved =
      cachedEquipment ?? cachedSummaries?.find((summary) => summary.id === equipmentId) ?? null;
    if (!saved || saved.id !== equipmentId || saved.organization_id !== cacheOrgId) return null;

    return {
      equipment: {
        id: saved.id,
        name: saved.name,
        manufacturer: saved.manufacturer ?? '',
        model: saved.model ?? '',
        serialNumber: saved.serial_number ?? '',
        status: saved.status,
        location: saved.location ?? null,
        workingHours: offlineWorkingHours ?? saved.working_hours ?? null,
        imageReference: null,
        defaultPmTemplateId: saved.default_pm_template_id ?? null,
        team: saved.team ? { id: saved.team.id, name: saved.team.name } : null,
      },
      organization: {
        id: cacheOrganization.id,
        name: cacheOrganization.name,
        scan_location_collection_enabled: cacheOrganization.scanLocationCollectionEnabled,
      },
      userRole: cacheUserRole,
    };
  }, [
    payload,
    accessDenied,
    orgIdFromUrl,
    equipmentId,
    cacheOrgId,
    cacheOrganization,
    cacheUserRole,
    error,
    isOnline,
    cachedEquipment,
    cachedSummaries,
    offlineWorkingHours,
  ]);

  // A reading saved on this device is newer than both the live lookup (which
  // can return before the saved reading has synced) and the downloaded copy.
  const activePayload = useMemo((): EquipmentQRPayload | null => {
    const base = payload ?? offlinePayload;
    if (!base || offlineWorkingHours === null) return base;
    if (base.equipment.workingHours === offlineWorkingHours) return base;
    return { ...base, equipment: { ...base.equipment, workingHours: offlineWorkingHours } };
  }, [payload, offlinePayload, offlineWorkingHours]);
  const isOfflineView = !payload && !!offlinePayload;
  const scanEquipmentId = activePayload?.equipment.id;
  const scanOrganizationId = activePayload?.organization.id;
  const scanCollectsLocation = activePayload?.organization.scan_location_collection_enabled ?? false;
  const scanningOffline = isOfflineView;

  // A scan is the record of who was at the machine and when. It is logged
  // once per page load; with no connection it is kept on the device with the
  // time it happened and recorded when the connection returns.
  useEffect(() => {
    if (photoLookup || !scanEquipmentId || !scanOrganizationId || !user || scanStartedRef.current) return;

    scanStartedRef.current = true;
    setScanStatus('logging');
    const scannedAt = new Date().toISOString();

    const saveForLater = () =>
      queueOfflineScan({
        organizationId: scanOrganizationId,
        equipmentId: scanEquipmentId,
        scannedAt,
      }).then((id) => {
        setScanId(id);
        setScanStatus('saved-offline');
      });

    if (scanningOffline) {
      saveForLater().catch((queueError) => {
        logger.error('Failed to save offline scan', queueError);
        setScanStatus('failed');
      });
      return;
    }

    const logWithoutLocation = (notes: string) => insertScan(scanEquipmentId, null, notes);

    const logScan = async (): Promise<string> => {
      const userLimitedPi = await userLimitsSensitivePi(user.id);

      if (!scanCollectsLocation || userLimitedPi || !('geolocation' in navigator)) {
        return logWithoutLocation('QR code scan');
      }

      return await new Promise<string>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          position => {
            const location = `${position.coords.latitude.toFixed(6)}, ${position.coords.longitude.toFixed(6)}`;
            insertScan(scanEquipmentId, location, 'QR code scan with location')
              .then(resolve)
              .catch(reject);
          },
          () => {
            logWithoutLocation('QR code scan (location denied)')
              .then(resolve)
              .catch(reject);
          },
          {
            enableHighAccuracy: false,
            timeout: 5000,
            maximumAge: 300000,
          }
        );
      });
    };

    logScan()
      .then((id) => {
        setScanId(id);
        setScanStatus('logged');
      })
      .catch((scanError: unknown) => {
        // The connection dropped between loading the page and logging the
        // scan: keep the scan instead of losing it.
        const message = scanError instanceof Error ? scanError.message : null;
        if (!isConnectivityError(message, navigator.onLine)) {
          setScanStatus('failed');
          return;
        }
        saveForLater().catch(() => setScanStatus('failed'));
      });
  }, [photoLookup, scanEquipmentId, scanOrganizationId, scanCollectsLocation, scanningOffline, user]);

  const hasEquipmentToShow = !!activePayload;
  useEffect(() => {
    if (!hasEquipmentToShow) return;

    const frameId = window.requestAnimationFrame(() => setShowQuickActions(true));
    return () => window.cancelAnimationFrame(frameId);
  }, [hasEquipmentToShow]);

  const openDashboardRecord = useCallback(async () => {
    if (!activePayload) return;
    persistDashboardOrganizationSelection(activePayload.organization.id);
    // Best-effort scan attribution; never block navigation on it.
    if (scanId && scanStatus === 'logged') {
      try {
        await recordScanFollowUpEvent({
          organizationId: activePayload.organization.id,
          scanId,
          equipmentId: activePayload.equipment.id,
          eventType: 'dashboard_opened',
        });
      } catch (error) {
        logger.error('Failed to record dashboard_opened scan follow-up event', error);
      }
    }
    window.location.assign(`/dashboard/equipment/${activePayload.equipment.id}`);
  }, [activePayload, scanId, scanStatus]);

  // Team memberships for the permission check when the server cannot be
  // reached: the saved session's when it is for this organization, otherwise
  // the ones remembered from the last time this organization was open.
  const savedTeamMemberships = useMemo(() => {
    if (sessionData && sessionData.currentOrganizationId === scanOrganizationId) {
      return sessionData.teamMemberships.map((membership) => ({
        teamId: membership.teamId,
        role: membership.role,
      }));
    }
    return scanOrganizationId === cacheOrgId ? rememberedTeamMemberships ?? undefined : undefined;
  }, [sessionData, scanOrganizationId, cacheOrgId, rememberedTeamMemberships]);

  if (authLoading || isLoading) {
    return <QrPageLoadingShell />;
  }

  if (!activePayload) {
    const couldNotReachServer = isConnectivityError(error, isOnline);

    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-5 w-5" />
              Unable to Open Equipment
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                {couldNotReachServer
                  ? 'You have no connection and this equipment has not been saved on this device yet. Open the Equipment list once while connected to make it available offline.'
                  : error || 'Equipment not found'}
              </AlertDescription>
            </Alert>
            <Button className="w-full" onClick={() => window.location.assign('/dashboard')}>
              Go to Dashboard
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { equipment, organization } = activePayload;
  const currentYear = new Date().getFullYear();
  const heroImageSrc = heroImageUrl && !heroImageFailed ? heroImageUrl : null;

  const teamRole = activePayload.userRole === 'member'
    ? activePayload.teamRole ?? savedTeamMemberships?.find(m => m.teamId === equipment.team?.id)?.role
    : undefined;
  const customerRole = teamRole === 'viewer' || teamRole === 'requestor' ? teamRole : undefined;
  const quickActions = showQuickActions && (
    <Suspense fallback={<div className="h-44 rounded-lg border bg-muted/30" aria-hidden="true" />}>
      <EquipmentQRQuickActions
        equipment={{
          id: equipment.id,
          name: equipment.name,
          organizationId: organization.id,
          teamId: equipment.team?.id ?? null,
          workingHours: equipment.workingHours,
          defaultPmTemplateId: equipment.defaultPmTemplateId,
        }}
        scanId={scanId}
        userRole={activePayload.userRole as Role}
        customerRole={customerRole}
        savedTeamMemberships={savedTeamMemberships}
        userDisplayName={
          (user?.user_metadata?.name as string | undefined) || user?.email?.split('@')[0] || 'User'
        }
        onWorkingHoursUpdated={(newHours) => {
          setOfflineWorkingHours(newHours);
          setPayload((prev) =>
            prev ? { ...prev, equipment: { ...prev.equipment, workingHours: newHours } } : prev
          );
        }}
      />
    </Suspense>
  );

  return (
    <QrOfflineQueue organizationId={organization.id}>
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-4 py-5 sm:py-8">
        <div className="mb-5 flex items-center justify-between">
          <a
            href={PRODUCTION_URL}
            className="flex items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            aria-label="Open EquipQR production site"
          >
            <EquipQRIcon className="h-9 w-9" title="" />
            <div>
              <p className="text-sm font-semibold">EquipQR</p>
              <p className="text-xs text-muted-foreground">Scanned equipment</p>
            </div>
          </a>
          <Badge variant="outline" className={getStatusClasses(equipment.status)}>
            {getStatusLabel(equipment.status)}
          </Badge>
        </div>

        <Card className="overflow-hidden">
          <CardHeader className="flex flex-row items-start gap-3 space-y-0 pb-3">
            <div className="size-16 shrink-0 overflow-hidden rounded-lg bg-muted sm:size-24">
              {heroImageSrc ? (
                <img
                  src={heroImageSrc}
                  alt={equipment.name}
                  className="h-full w-full object-cover"
                  decoding="async"
                  onError={() => setHeroImageFailed(true)}
                />
              ) : (
                <div className="flex h-full items-center justify-center">
                  <Forklift className="size-8 text-muted-foreground/60" />
                </div>
              )}
            </div>
            <div className="min-w-0 break-words">
              <p className="text-xs font-medium text-muted-foreground">
                {organization.name}
              </p>
              <CardTitle className="mt-1 text-xl leading-tight">{equipment.name}</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                {equipment.manufacturer} {equipment.model} S/N {equipment.serialNumber}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <EquipmentServiceSummaryBadge
                  equipmentId={equipment.id}
                  organizationId={organization.id}
                />
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {isOfflineView ? (
              <Alert>
                <WifiOff className="h-4 w-4" />
                <AlertDescription>
                  No connection. You can keep working: everything you do here is saved on this
                  device and syncs automatically when you are back online.
                </AlertDescription>
              </Alert>
            ) : null}
            <QrPendingSyncNotice />
            {!isOfflineView && user && <RentalLink org={organization.id} equipment={equipment.id} />}
            <dl className="flex flex-wrap gap-x-5 gap-y-2 border-y py-3 text-sm">
              <div>
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <MapPin className="h-4 w-4" aria-hidden />
                  Location
                </dt>
                <dd className="mt-1 break-words">{equipment.location || 'No location set'}</dd>
              </div>
              <div>
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <Clock className="h-4 w-4" aria-hidden />
                  Working Hours
                </dt>
                <dd className="mt-1 font-semibold tabular-nums">
                  {equipment.workingHours == null ? 'Not recorded' : `${equipment.workingHours.toLocaleString()} hours`}
                </dd>
              </div>
              {equipment.team && (
                <div>
                  <dt className="text-muted-foreground">Assigned Team</dt>
                  <dd className="mt-1 break-words">{equipment.team.name}</dd>
                </div>
              )}
            </dl>

            <EquipmentQROpenWorkOrders
              organizationId={organization.id}
              equipmentId={equipment.id}
            />

            {quickActions}

            {!isOfflineView && (
              <div className="flex flex-wrap gap-x-4">
                <VideoGuideLink article="field-work/scan-equipment-qr">Watch how to use a QR label</VideoGuideLink>
                <VideoGuideLink article="work-orders/submit-request-as-requestor">Watch how to request service</VideoGuideLink>
              </div>
            )}

            <EquipmentManuals key={equipment.id} org={organization.id} equipment={equipment.id} />

            <div className="text-sm" role="status">
              <p className="font-medium">
                {photoLookup ? 'Opened from a photo. No scan or location recorded.' : scanStatus === 'logged'
                  ? 'Scan recorded'
                  : scanStatus === 'saved-offline'
                    ? 'Scan saved on this device'
                    : scanStatus === 'failed'
                      ? 'Equipment loaded, scan log failed'
                      : 'Recording scan...'}
              </p>
              <p className="mt-1 text-muted-foreground">
                {scanStatus === 'saved-offline'
                  ? 'It will be recorded with the time of this scan when you are back online.'
                  : customerRole
                    ? 'Open the full record to see service history for this machine.'
                    : 'Use the actions above for field updates, or continue to the full dashboard record for parts, scans, and history.'}
              </p>
            </div>

            <EquipmentQRLastPMCard
              organizationId={organization.id}
              details={latestPmQuery.data ?? null}
              isLoading={latestPmQuery.isLoading}
              isError={latestPmQuery.isError}
            />

            <Button className="w-full" size="lg" variant="outline" onClick={openDashboardRecord}>
              Open Full Dashboard Record
            </Button>
          </CardContent>
        </Card>

        <footer className="mt-5 text-center text-[11px] leading-relaxed text-muted-foreground">
          <p>© {currentYear} Columbia Cloudworks LLC. All rights reserved.</p>
          <p>EquipQR® is a registered trademark of Columbia Cloudworks LLC.</p>
        </footer>
      </main>
    </div>
    </QrOfflineQueue>
  );
};

export default EquipmentQRScan;
