import React, { useCallback, useEffect, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  APIProviderContext,
  Map,
} from '@vis.gl/react-google-maps';
import { ErrorBoundary } from '@/components/ui/error-boundary';
import { MapsUnavailableRetryPanel } from '@/components/location/MapsUnavailableRetryPanel';

const MINI_MAP_LIBRARIES = ['places', 'marker'];
const REQUIRED_LIBRARIES = ['core', 'maps', ...MINI_MAP_LIBRARIES];

function MiniMapReadiness({ children }: { children: React.ReactNode }) {
  const provider = React.useContext(APIProviderContext);

  // After a blocked script, vis.gl 1.8.3 can keep its global FAILED status
  // even when a fresh provider imports every library. Restore readiness only
  // for this map, and only after all imports on this mount have succeeded.
  if (
    provider?.status === APILoadingStatus.FAILED &&
    REQUIRED_LIBRARIES.every(name => provider.loadedLibraries[name])
  ) {
    return (
      <APIProviderContext.Provider value={{ ...provider, status: APILoadingStatus.LOADED }}>
        {children}
      </APIProviderContext.Provider>
    );
  }

  return children;
}

type LocationMiniMapProps = {
  apiKey: string;
  mapHeight: string;
  center: { lat: number; lng: number };
  mapId: string | null;
  isDark: boolean;
  defaultZoom?: number;
  zoomControl?: boolean;
};

export function LocationMiniMap(props: LocationMiniMapProps) {
  const [attempt, setAttempt] = useState(0);
  const fallback = (
    <MapsUnavailableRetryPanel
      mapHeight={props.mapHeight}
      onRetry={() => setAttempt(value => value + 1)}
    />
  );

  // Keep the boundary mounted during teardown. A partially initialized marker
  // can throw both when setting its position and when detaching from the map.
  return (
    <ErrorBoundary key={attempt} fallback={fallback}>
      <MapAttempt {...props} fallback={fallback} />
    </ErrorBoundary>
  );
}

function MapAttempt({
  apiKey,
  mapHeight,
  center,
  mapId,
  isDark,
  defaultZoom = 14,
  zoomControl = false,
  fallback,
}: LocationMiniMapProps & { fallback: React.ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const handleFailure = useCallback(() => setStatus('failed'), []);
  const handleIdle = useCallback(() => {
    setStatus(current => current === 'loading' ? 'ready' : current);
  }, []);

  // A stalled script or module may never call the provider's error handler.
  useEffect(() => {
    if (status !== 'loading') return;
    const timer = window.setTimeout(handleFailure, 20_000);
    return () => window.clearTimeout(timer);
  }, [handleFailure, status]);

  // Google can reject the referrer after the provider reports a successful load.
  useEffect(() => {
    const previous = window.gm_authFailure;
    const onAuthFailure = () => {
      handleFailure();
      previous?.();
    };
    window.gm_authFailure = onAuthFailure;
    return () => {
      if (window.gm_authFailure !== onAuthFailure) return;
      if (previous) window.gm_authFailure = previous;
      else delete window.gm_authFailure;
    };
  }, [handleFailure]);

  if (status === 'failed') return fallback;

  return (
    <div className="relative rounded-lg overflow-hidden border" style={{ height: mapHeight }}>
      <APIProvider apiKey={apiKey} libraries={MINI_MAP_LIBRARIES} onError={handleFailure}>
        <MiniMapReadiness>
          <Map
            mapId={mapId ?? undefined}
            defaultCenter={center}
            defaultZoom={defaultZoom}
            gestureHandling="cooperative"
            disableDefaultUI
            zoomControl={zoomControl}
            streetViewControl={false}
            mapTypeControl={false}
            fullscreenControl={false}
            colorScheme={isDark ? 'DARK' : 'LIGHT'}
            style={{ width: '100%', height: '100%' }}
            onIdle={handleIdle}
          >
            {mapId ? <MiniMapMarker position={center} /> : null}
          </Map>
        </MiniMapReadiness>
      </APIProvider>
      {status === 'loading' && (
        <div
          role="status"
          className="absolute inset-0 flex items-center justify-center bg-muted text-xs text-muted-foreground"
        >
          Loading map...
        </div>
      )}
    </div>
  );
}

function MiniMapMarker({ position }: { position: { lat: number; lng: number } }) {
  return (
    <AdvancedMarker position={position}>
      <div className="flex h-3 w-3 items-center justify-center rounded-full border-2 border-white bg-primary shadow-md" />
    </AdvancedMarker>
  );
}
