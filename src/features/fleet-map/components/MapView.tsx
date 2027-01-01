import { createPortal } from 'react-dom';
import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  APIProvider,
  Map,
  AdvancedMarker,
  InfoWindow,
  useMap,
  useAdvancedMarkerRef,
} from '@vis.gl/react-google-maps';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ExternalLink, Clock, Wrench, Users, Navigation, Star, Maximize2, ArrowLeft, ChevronRight } from 'lucide-react';
import { MapsAuthFailureCard } from '@/features/fleet-map/components/MapsAuthFailureCard';
import {
  buildMapsAuthFailureFromLocation,
  type MapsAuthFailure,
} from '@/features/fleet-map/utils/mapsAuthFailure';
import { useNavigate } from 'react-router-dom';
import { format, formatDistanceToNow, isValid, parseISO } from 'date-fns';
import { DATE_DISPLAY_FORMAT } from '@/config/date-formats';
import { buildGoogleMapsUrlFromCoords, FLEET_MAP_SOURCE_LABELS, type FleetMapSource } from '@/utils/effectiveLocation';
import ClickableAddress from '@/components/ui/ClickableAddress';
import { cn } from '@/lib/utils';
import { logger } from '@/utils/logger';
import { useIsDarkTheme, useThemeVersion } from '@/hooks/useThemeVersion';
import type { EquipmentLocation, TeamHQLocation } from '@/features/fleet-map/types/locations';
import { displayableImageSrc, withResolvedEquipmentImages } from '@/services/imageUploadService';

export type { EquipmentLocation, TeamHQLocation };

function buildResolvedImageUrlById(locations: EquipmentLocation[]): Record<string, string | null> {
  return Object.fromEntries(
    locations.map((location) => [location.id, displayableImageSrc(location.image_url) ?? null]),
  );
}

function formatDate(dateString: string): string {
  try {
    const date = parseISO(dateString);
    if (!isValid(date)) return 'Invalid date';
    return format(date, DATE_DISPLAY_FORMAT);
  } catch {
    return 'Invalid date';
  }
}

function getRelativeTime(dateString: string): string {
  try {
    const date = parseISO(dateString);
    if (!isValid(date)) return 'Invalid date';
    const diffInMinutes = Math.abs(Date.now() - date.getTime()) / (1000 * 60);
    if (diffInMinutes < 1) return 'just now';
    return formatDistanceToNow(date, { addSuffix: true });
  } catch {
    return 'Invalid date';
  }
}

type SourceType = FleetMapSource;

type MarkerColor = {
  fill: string;
  stroke: string;
  label: string;
};

const SOURCE_TOKEN_CONFIG: Record<SourceType, { token: 'info' | 'primary' | 'success' | 'warning'; label: string }> = {
  team: { token: 'info', label: FLEET_MAP_SOURCE_LABELS.team },
  manual: { token: 'primary', label: FLEET_MAP_SOURCE_LABELS.manual },
  scan: { token: 'success', label: FLEET_MAP_SOURCE_LABELS.scan },
  legacy: { token: 'warning', label: FLEET_MAP_SOURCE_LABELS.legacy },
  geocoded: { token: 'warning', label: FLEET_MAP_SOURCE_LABELS.geocoded },
};

const SOURCE_TOKEN_CLASSES: Record<
  SourceType,
  { badge: string; dot: string }
> = {
  team: {
    badge: 'bg-info text-info-foreground',
    dot: 'bg-info',
  },
  manual: {
    badge: 'bg-primary text-primary-foreground',
    dot: 'bg-primary',
  },
  scan: {
    badge: 'bg-success text-success-foreground',
    dot: 'bg-success',
  },
  legacy: {
    badge: 'bg-warning text-warning-foreground',
    dot: 'bg-warning',
  },
  geocoded: {
    badge: 'bg-warning text-warning-foreground',
    dot: 'bg-warning',
  },
};

const TEAM_HQ_CLASSES = {
  subtle: 'bg-warning/20',
  icon: 'text-warning',
  badge: 'bg-warning text-warning-foreground',
  dot: 'text-warning',
};

const SOURCE_TOKEN_FALLBACKS: Record<SourceType, string> = {
  team: '#3B82F6',
  manual: '#7C3AED',
  scan: '#16A34A',
  legacy: '#F59E0B',
  geocoded: '#F59E0B',
};

const TEAM_HQ_TOKEN = { token: 'warning' as const, label: 'Team HQ', fallback: '#D97706' };

function hslToHex(h: number, s: number, l: number): string {
  const normalizedS = s / 100;
  const normalizedL = l / 100;
  const chroma = (1 - Math.abs(2 * normalizedL - 1)) * normalizedS;
  const huePrime = h / 60;
  const x = chroma * (1 - Math.abs((huePrime % 2) - 1));

  let r: number;
  let g: number;
  let b: number;
  if (huePrime >= 0 && huePrime < 1) [r, g, b] = [chroma, x, 0];
  else if (huePrime < 2) [r, g, b] = [x, chroma, 0];
  else if (huePrime < 3) [r, g, b] = [0, chroma, x];
  else if (huePrime < 4) [r, g, b] = [0, x, chroma];
  else if (huePrime < 5) [r, g, b] = [x, 0, chroma];
  else [r, g, b] = [chroma, 0, x];

  const matchLightness = normalizedL - chroma / 2;
  const toHex = (value: number) =>
    Math.round((value + matchLightness) * 255)
      .toString(16)
      .padStart(2, '0');

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function darkenHex(hexColor: string, amount = 0.2): string {
  const hex = hexColor.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return hexColor;

  const clamp = (value: number) => Math.max(0, Math.min(255, value));
  const darken = (value: number) => clamp(Math.round(value * (1 - amount)));

  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);

  return `#${darken(r).toString(16).padStart(2, '0')}${darken(g).toString(16).padStart(2, '0')}${darken(b).toString(16).padStart(2, '0')}`;
}

function resolveTokenHex(tokenName: string, fallbackHex: string): string {
  if (typeof window === 'undefined') return fallbackHex;
  const rawTokenValue = getComputedStyle(document.documentElement)
    .getPropertyValue(`--${tokenName}`)
    .trim();
  const hslMatch = rawTokenValue.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  if (!hslMatch) return fallbackHex;

  const [, h, s, l] = hslMatch;
  return hslToHex(Number(h), Number(s), Number(l));
}

const sourceSymbols: Record<SourceType, string> = {
  team: 'T', manual: 'M', scan: 'S', legacy: 'L', geocoded: 'G',
};

function buildMarkerSvg(fillColor: string, strokeColor: string, source: SourceType): string {
  return `<svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M14 0C6.268 0 0 6.268 0 14c0 10.5 14 22 14 22s14-11.5 14-22C28 6.268 21.732 0 14 0z" fill="${fillColor}" stroke="${strokeColor}" stroke-width="1.5"/>
    <circle cx="14" cy="14" r="9" fill="white"/>
    <text x="14" y="18" fill="#111827" text-anchor="middle" font-weight="bold" font-size="12">${sourceSymbols[source]}</text>
  </svg>`;
}

/**
 * Star-shaped marker SVG for team HQ locations.
 * Uses a map pin outline with a 5-point star center instead of a circle.
 */
function buildStarMarkerSvg(fillColor: string, strokeColor: string): string {
  return `<svg width="32" height="40" viewBox="0 0 32 40" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M16 0C8.268 0 2 6.268 2 14c0 10.5 14 24 14 24s14-13.5 14-24C30 6.268 23.732 0 16 0z" fill="${fillColor}" stroke="${strokeColor}" stroke-width="1.5"/>
    <path d="M16 6.5l1.9 3.8 4.2.6-3 3 .7 4.2L16 16l-3.8 2.1.7-4.2-3-3 4.2-.6z" fill="white" opacity="0.95"/>
  </svg>`;
}

interface MapViewProps {
  fitControl?: { target: HTMLDivElement | null; reveal: () => void };
  googleMapsKey: string;
  /**
   * Cloud-managed Map ID required for vector maps + Advanced Markers.
   * `null` triggers a one-time console warning and renders a degraded
   * experience (raster tiles, fallback marker rendering by Google).
   */
  mapId?: string | null;
  equipmentLocations: EquipmentLocation[];
  filteredLocations: EquipmentLocation[];
  /** Team HQ locations to display with star markers */
  teamHQLocations?: TeamHQLocation[];
  /**
   * Ignored — kept for API compatibility with the prior implementation.
   * The vis.gl `<APIProvider>` handles loading internally.
   */
  isMapsLoaded?: boolean;
  /** Ignored — kept for API compatibility. */
  mapsLoadError?: Error;
  /** When set, the map centers on this equipment and opens its info window */
  focusEquipmentId?: string | null;
  onEquipmentSelectionChange?: (id: string | null) => void;
  sourceControl?: { value: SourceType | 'all'; onChange: (value: SourceType | 'all') => void };
}

function EquipmentPopup({ location }: { location: EquipmentLocation }) {
  const navigate = useNavigate();
  const sourceType: SourceType = location.source;
  const sourceConfig = SOURCE_TOKEN_CONFIG[sourceType];
  const sourceClasses = SOURCE_TOKEN_CLASSES[sourceType];
  const popupImageSrc = displayableImageSrc(location.image_url);

  return (
    <div className="min-w-0">
      {/* Header */}
      <div className="flex flex-wrap gap-2 mb-3">
        {popupImageSrc && (
          <img
            src={popupImageSrc}
            alt={location.name}
            className="w-14 h-14 object-cover rounded-lg border flex-shrink-0"
            loading="lazy"
            decoding="async"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
        )}
        <div className="min-w-0 flex-1 basis-36">
          <h3 className="font-semibold text-sm text-foreground wrap-anywhere">{location.name}</h3>
          <p className="wrap-anywhere text-xs text-muted-foreground" title={`${location.manufacturer} ${location.model}`}>
            {location.manufacturer} {location.model}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium",
                sourceClasses.badge
              )}
            >
              {sourceConfig.label}
            </span>
            {location.team_name && (
              <span className="inline-flex min-w-0 items-center gap-0.5 text-xs text-muted-foreground wrap-anywhere">
                <Users className="h-2.5 w-2.5" />
                {location.team_name}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Details */}
      <div className="space-y-1.5 text-xs mb-3">
        <div className="flex flex-wrap justify-between gap-x-2">
          <span className="text-muted-foreground">Serial:</span>
          <span className="min-w-0 font-mono text-foreground wrap-anywhere">{location.serial_number}</span>
        </div>
        {location.working_hours != null && (
          <div className="flex justify-between">
            <span className="text-muted-foreground flex items-center gap-1"><Clock className="h-3 w-3" />Hours:</span>
            <span className="text-foreground">{location.working_hours.toLocaleString()}</span>
          </div>
        )}
        {location.last_maintenance && (
          <div className="flex justify-between">
            <span className="text-muted-foreground flex items-center gap-1"><Wrench className="h-3 w-3" />Maintenance:</span>
            <span className="text-foreground">{formatDate(location.last_maintenance)}</span>
          </div>
        )}
        {location.formatted_address && (
          <div className="pt-1">
            <ClickableAddress
              address={location.formatted_address}
              lat={location.lat}
              lng={location.lng}
              className="text-xs"
            />
          </div>
        )}
        {location.location_updated_at && (
          <div className="text-[10px] text-muted-foreground">
            Updated {getRelativeTime(location.location_updated_at)}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          className="min-h-11 flex-1 basis-32 text-sm"
          onClick={() => navigate(`/dashboard/equipment/${location.id}`)}
        >
          <ExternalLink className="h-3 w-3 mr-1" />
          Details
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="min-h-11 flex-1 basis-32 text-sm"
          onClick={() => {
            window.open(buildGoogleMapsUrlFromCoords(location.lat, location.lng), '_blank');
          }}
        >
          <Navigation className="h-3 w-3 mr-1" />
          Directions
        </Button>
      </div>
    </div>
  );
}

function TeamPopup({ hq }: { hq: TeamHQLocation }) {
  const navigate = useNavigate();
  return (
    <div className="min-w-0">
      {/* Header */}
      <div className="flex items-center gap-2 mb-2">
        <div
          className={cn("p-1.5 rounded-full flex-shrink-0", TEAM_HQ_CLASSES.subtle)}
        >
          <Star className={cn("h-4 w-4", TEAM_HQ_CLASSES.icon)} />
        </div>
        <div className="min-w-0">
          <h3 className="font-semibold text-sm text-foreground wrap-anywhere">{hq.name}</h3>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium",
              TEAM_HQ_CLASSES.badge
            )}
          >
            {TEAM_HQ_TOKEN.label}
          </span>
        </div>
      </div>

      {/* Address */}
      {hq.formatted_address && (
        <div className="mb-3">
          <ClickableAddress
            address={hq.formatted_address}
            lat={hq.lat}
            lng={hq.lng}
            className="text-xs"
          />
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          className="min-h-11 flex-1 basis-32 text-sm"
          onClick={() => navigate(`/dashboard/teams/${hq.id}`)}
        >
          <ExternalLink className="h-3 w-3 mr-1" />
          View Team
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="min-h-11 flex-1 basis-32 text-sm"
          onClick={() => {
            window.open(buildGoogleMapsUrlFromCoords(hq.lat, hq.lng), '_blank');
          }}
        >
          <Navigation className="h-3 w-3 mr-1" />
          Directions
        </Button>
      </div>
    </div>
  );
}

type Place =
  | { kind: 'equipment'; location: EquipmentLocation }
  | { kind: 'hq'; location: TeamHQLocation };

interface MarkerGroup {
  key: string;
  places: Place[];
}

const placeKey = (place: Place) => `${place.kind}:${place.location.id}`;

// Only group exact matches. Nearby pins still separate as the user zooms.
function groupPlaces(equipment: EquipmentLocation[], teams: TeamHQLocation[]): MarkerGroup[] {
  const groups = new globalThis.Map<string, MarkerGroup>();
  const add = (place: Place) => {
    const { lat, lng } = place.location;
    const key = `point:${lat},${lng}`;
    const group = groups.get(key);
    if (group) group.places.push(place);
    else groups.set(key, { key, places: [place] });
  };
  equipment.forEach(location => add({ kind: 'equipment', location }));
  teams.forEach(location => add({ kind: 'hq', location }));
  return [...groups.values()];
}

function SharedLocationList({ places, title, onSelect }: {
  places: Place[];
  title: string;
  onSelect: (place: Place) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);

  // Maps sizes its own scrolling container. Check the last row after layout,
  // including when the map pans or a narrow phone wraps a long name.
  useEffect(() => {
    const last = list.current?.lastElementChild;
    if (!last || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setMoreBelow(entry.intersectionRatio < 0.99);
    }, { threshold: 0.99 });
    observer.observe(last);
    return () => observer.disconnect();
  }, [places]);

  return (
    <>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {moreBelow && <span className="text-xs text-muted-foreground">Scroll ↓</span>}
      </div>
      <ul ref={list} className="divide-y">
        {places.map(place => (
          <li key={placeKey(place)}>
            <button
              type="button"
              className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-1.5 py-1 text-left text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              onClick={() => onSelect(place)}
            >
              <span className="min-w-0 wrap-anywhere">
                <span className="block text-sm font-semibold">{place.location.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {place.kind === 'hq' ? 'Team HQ' : [
                    place.location.serial_number && `S/N ${place.location.serial_number}`,
                    place.location.team_name,
                  ].filter(Boolean).join(' · ') || 'Equipment'}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function FleetMarker({
  group, selection, onSelect, onClose, sourceColors, teamHQColor,
}: {
  group: MarkerGroup;
  selection: string | null;
  onSelect: (place?: Place) => void;
  onClose: () => void;
  sourceColors: Record<SourceType, MarkerColor>;
  teamHQColor: MarkerColor;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const { places, key } = group;
  const first = places[0];
  const shared = places.length > 1;
  const selected = places.find(place => placeKey(place) === selection);
  const showList = shared && selection === key;
  const title = shared ? `${places.length} at this location` : first.location.name;
  const colors = first.kind === 'hq' ? teamHQColor : sourceColors[first.location.source];

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: first.location.lat, lng: first.location.lng }}
        onClick={() => onSelect(shared ? undefined : first)}
        title={title}
        zIndex={shared || first.kind === 'hq' ? 1000 : undefined}
      >
        {shared ? (
          <div className="grid h-11 min-w-11 place-items-center rounded-full border-2 border-background bg-primary px-2 text-base font-bold text-primary-foreground shadow-lg">
            {places.length}
          </div>
        ) : (
          <div
            style={{ transform: first.kind === 'hq' ? 'translateY(-20px)' : 'translateY(-18px)', pointerEvents: 'none' }}
            dangerouslySetInnerHTML={{ __html: first.kind === 'hq'
              ? buildStarMarkerSvg(colors.fill, colors.stroke)
              : buildMarkerSvg(colors.fill, colors.stroke, first.location.source) }}
          />
        )}
      </AdvancedMarker>
      {marker && (showList || selected) && (
        <InfoWindow key={selection} anchor={marker} onClose={onClose} className="w-80 max-w-full">
          <div className="min-w-0 px-2 pb-2">
            {showList ? (
              <SharedLocationList places={places} title={title} onSelect={onSelect} />
            ) : selected && (
              <>
                {shared && (
                  <Button variant="ghost" className="mb-2 min-h-11 w-full justify-start px-1" onClick={() => onSelect()}>
                    <ArrowLeft aria-hidden /> All {places.length} here
                  </Button>
                )}
                {selected.kind === 'equipment'
                  ? <EquipmentPopup location={selected.location} />
                  : <TeamPopup hq={selected.location} />}
              </>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
}

// ── Component ─────────────────────────────────────────────────

/**
 * Inner map content. Lives inside <APIProvider> so it can use `useMap()` and
 * the marker / info window components which require the provider context.
 */
const MapContent: React.FC<{
  fitControl?: MapViewProps['fitControl'];
  filteredLocations: EquipmentLocation[];
  teamHQLocations: TeamHQLocation[];
  focusEquipmentId?: string | null;
  onEquipmentSelectionChange?: (id: string | null) => void;
  sourceControl?: MapViewProps['sourceControl'];
}> = ({
  filteredLocations,
  teamHQLocations,
  focusEquipmentId,
  onEquipmentSelectionChange,
  fitControl,
  sourceControl,
}) => {
  const map = useMap();
  const [selection, setSelection] = useState<string | null>(null);
  const [localSource, setLocalSource] = useState<SourceType | 'all'>('all');
  const sourceFilter = sourceControl?.value ?? localSource;
  const setSourceFilter = sourceControl?.onChange ?? setLocalSource;
  const [resolvedImageUrlsById, setResolvedImageUrlsById] = useState<Record<string, string | null>>(
    () => buildResolvedImageUrlById(filteredLocations),
  );
  const themeVersion = useThemeVersion();
  const hasAutoFitted = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const fallbackImageUrlsById = buildResolvedImageUrlById(filteredLocations);

    setResolvedImageUrlsById(fallbackImageUrlsById);

    void withResolvedEquipmentImages(filteredLocations)
      .then((resolvedLocations) => {
        if (cancelled) return;
        setResolvedImageUrlsById(
          Object.fromEntries(
            resolvedLocations.map((location) => [location.id, location.image_url ?? null]),
          ),
        );
      })
      .catch(() => {
        if (cancelled) return;
        setResolvedImageUrlsById(fallbackImageUrlsById);
      });

    return () => {
      cancelled = true;
    };
  }, [filteredLocations]);

  const resolvedLocations = useMemo(
    () =>
      filteredLocations.map((location) => ({
        ...location,
        image_url:
          resolvedImageUrlsById[location.id] ?? displayableImageSrc(location.image_url) ?? null,
      })),
    [filteredLocations, resolvedImageUrlsById],
  );

  const visibleLocations = useMemo(() => {
    if (sourceFilter === 'all') {
      return resolvedLocations;
    }
    return resolvedLocations.filter((location) => location.source === sourceFilter);
  }, [resolvedLocations, sourceFilter]);

  const groups = useMemo(
    () => groupPlaces(visibleLocations, teamHQLocations),
    [visibleLocations, teamHQLocations],
  );

  const sourceColors = useMemo<Record<SourceType, MarkerColor>>(() => {
    return (Object.keys(SOURCE_TOKEN_CONFIG) as SourceType[]).reduce((accumulator, sourceType) => {
      const config = SOURCE_TOKEN_CONFIG[sourceType];
      const fill = resolveTokenHex(config.token, SOURCE_TOKEN_FALLBACKS[sourceType]);
      accumulator[sourceType] = {
        fill,
        stroke: darkenHex(fill, 0.22),
        label: config.label,
      };
      return accumulator;
    }, {} as Record<SourceType, MarkerColor>);
    // themeVersion is intentionally a dep so we re-resolve on theme switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeVersion]);

  const teamHQColor = useMemo<MarkerColor>(() => {
    const fill = resolveTokenHex(TEAM_HQ_TOKEN.token, TEAM_HQ_TOKEN.fallback);
    return {
      fill,
      stroke: darkenHex(fill, 0.3),
      label: TEAM_HQ_TOKEN.label,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeVersion]);

  // Compute the bounding box of all visible markers and fit the map to it.
  const fitAllMarkers = useCallback(() => {
    if (!map || typeof window === 'undefined' || !window.google?.maps) return;

    const allPoints: { lat: number; lng: number }[] = [
      ...visibleLocations.map((l) => ({ lat: l.lat, lng: l.lng })),
      ...teamHQLocations.map((h) => ({ lat: h.lat, lng: h.lng })),
    ];

    if (allPoints.length === 0) return;

    if (allPoints.length === 1) {
      map.panTo(allPoints[0]);
      map.setZoom(14);
      return;
    }

    const bounds = new window.google.maps.LatLngBounds();
    allPoints.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, { top: 60, right: 60, bottom: 60, left: 60 });

    // Cap zoom at 15 to prevent over-zooming on tightly-clustered markers.
    window.google.maps.event.addListenerOnce(map, 'idle', () => {
      const z = map.getZoom();
      if (z !== undefined && z > 15) map.setZoom(15);
    });
  }, [map, visibleLocations, teamHQLocations]);

  // Build a stable signature of the visible marker identities so we can
  // detect a meaningful dataset change (e.g. user switched the team filter)
  // and re-fit. Comparing by id keeps us from refitting on every re-render
  // even when the underlying data is the same.
  const markerSignature = useMemo(
    () =>
      [
        ...visibleLocations.map((l) => `e:${l.id}`),
        ...teamHQLocations.map((h) => `t:${h.id}`),
        sourceFilter,
      ]
        .sort()
        .join('|'),
    [visibleLocations, teamHQLocations, sourceFilter],
  );
  const lastFitSignature = useRef<string | null>(null);

  // Auto-fit when the map and data are both available, AND when the visible
  // marker set changes identity (e.g. team filter switched). The signature
  // check ensures we don't refit on cosmetic re-renders or after the user
  // manually pans away.
  useEffect(() => {
    if (!map) return;
    if (visibleLocations.length === 0 && teamHQLocations.length === 0) return;
    if (lastFitSignature.current === markerSignature) return;
    fitAllMarkers();
    hasAutoFitted.current = true;
    lastFitSignature.current = markerSignature;
  }, [map, markerSignature, visibleLocations, teamHQLocations, fitAllMarkers]);

  // Highlight the selected machine in the list without treating a marker tap
  // as a new request to center the camera. Maps positions its own popup.
  useEffect(() => {
    onEquipmentSelectionChange?.(selection?.startsWith('equipment:') ? selection.slice('equipment:'.length) : null);
  }, [selection, onEquipmentSelectionChange]);

  // Only an explicit request from the equipment list moves the camera.
  useEffect(() => {
    if (!focusEquipmentId || !map) return;
    const target = filteredLocations.find((l) => l.id === focusEquipmentId);
    if (target) {
      map.panTo({ lat: target.lat, lng: target.lng });
      map.setZoom(15);
      setSelection(`equipment:${target.id}`);
    }
  }, [focusEquipmentId, filteredLocations, map]);

  useEffect(() => {
    if (selection && !groups.some(group =>
      (group.key === selection && group.places.length > 1) ||
      group.places.some(place => placeKey(place) === selection)
    )) setSelection(null);
  }, [selection, groups]);

  return (
    <>
      {groups.map(group => (
        <FleetMarker
          key={group.key}
          group={group}
          selection={selection}
          sourceColors={sourceColors}
          teamHQColor={teamHQColor}
          onSelect={place => setSelection(place ? placeKey(place) : group.key)}
          onClose={() => setSelection(current => current === selection ? null : current)}
        />
      ))}

      {fitControl?.target && createPortal(
        <Button
          type="button" variant="outline" size="sm"
          className="h-11 gap-1.5 sm:h-8"
          title="Fit all markers in view" aria-label="Fit all markers in view"
          disabled={!map || !(visibleLocations.length || teamHQLocations.length)}
          onClick={() => {
            fitControl.reveal();
            setSelection(null);
            fitAllMarkers();
          }}
        >
          <Maximize2 aria-hidden className="h-4 w-4" />
          Fit all
        </Button>, fitControl.target
      )}

      {/* Map Legend — bottom-right to avoid conflict with Google's top-right controls */}
      <details className="absolute bottom-8 right-16 z-10 max-h-[75%] max-w-[min(220px,calc(100%-5rem))] overflow-y-auto rounded-xl border bg-background/95 px-3 shadow-lg open:pb-3">
        <summary className="cursor-pointer py-3 text-sm font-medium">
          {sourceFilter === 'all' ? 'Map key & filters' : SOURCE_TOKEN_CONFIG[sourceFilter].label}
        </summary>
        <p className="text-[11px] font-semibold text-muted-foreground/80 uppercase tracking-wider mb-2">Location Source</p>
        <Select
          value={sourceFilter}
          onValueChange={(value) => setSourceFilter(value as SourceType | 'all')}
        >
          <SelectTrigger aria-label="Filter map markers by location source" className="h-8 mb-2 text-xs">
            <SelectValue placeholder="All sources" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sources</SelectItem>
            {(Object.keys(SOURCE_TOKEN_CONFIG) as SourceType[]).map((sourceType) => (
              <SelectItem key={sourceType} value={sourceType}>
                {SOURCE_TOKEN_CONFIG[sourceType].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="space-y-1.5">
          {(Object.entries(sourceColors) as [SourceType, MarkerColor][]).map(([key, { label }]) => (
            <div key={key} className="flex items-center gap-2.5">
              <span className={cn("grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold", SOURCE_TOKEN_CLASSES[key].badge)}>{sourceSymbols[key]}</span>
              <span className="text-[11px] text-muted-foreground leading-none">{label}</span>
            </div>
          ))}
          {teamHQLocations.length > 0 && (
            <div className="flex items-center gap-2.5 pt-1.5 border-t border-border/40 mt-0.5">
              <Star className={cn("w-3 h-3 flex-shrink-0 fill-current", TEAM_HQ_CLASSES.dot)} />
              <span className="text-[11px] text-muted-foreground leading-none">{TEAM_HQ_TOKEN.label}</span>
            </div>
          )}
        </div>
      </details>

    </>
  );
};

let warnedNoMapId = false;

// Google Maps invokes `window.gm_authFailure` when the API key is rejected
// at runtime — most commonly `RefererNotAllowedMapError` when the page URL is
// not in the key's HTTP-referrer allowlist. Declared globally so the
// installer below can read/restore any prior handler safely.
declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

export const MapView: React.FC<MapViewProps> = ({
  googleMapsKey,
  mapId,
  equipmentLocations,
  filteredLocations,
  teamHQLocations = [],
  focusEquipmentId,
  onEquipmentSelectionChange,
  fitControl,
  sourceControl,
}) => {
  const totalMarkerCount = filteredLocations.length + teamHQLocations.length;
  const [mapsAuthError, setMapsAuthError] = useState<MapsAuthFailure | null>(null);

  // Install Google Maps' documented auth-failure hook so we can swap in a
  // friendly diagnostic instead of letting the downstream `marker.js`
  // TypeError bubble to the global ErrorBoundary. See issue #617.
  //
  // Safety: we capture any prior `gm_authFailure` and chain to it so we don't
  // silently suppress another feature's installer; on cleanup we only restore
  // if our installed handler is still the active one (defensive against a
  // later installer overwriting us during our lifetime), and we use `delete`
  // when there was no prior handler so we don't leave an `undefined` field on
  // `window`.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const previousHandler = window.gm_authFailure;
    const installed = (): void => {
      const failure = buildMapsAuthFailureFromLocation();
      logger.error(
        '[FleetMap] Google Maps gm_authFailure fired — the API key returned by ' +
          'public-google-maps-key is not authorized for this URL. Add the wildcard ' +
          'referrer entry to the key\'s HTTP-referrer allowlist in Google Cloud Console.',
        failure,
      );
      setMapsAuthError(failure);
      previousHandler?.();
    };
    window.gm_authFailure = installed;
    return () => {
      if (window.gm_authFailure !== installed) return;
      if (previousHandler === undefined) {
        delete window.gm_authFailure;
      } else {
        window.gm_authFailure = previousHandler;
      }
    };
  }, []);

  // Subscribe to <html> class mutations so the basemap colorScheme actually
  // updates when the user toggles light/dark. Without this, isDark is a
  // one-shot read at mount and the basemap can stay stuck in the wrong
  // palette until an unrelated re-render happens.
  const themeVersion = useThemeVersion();
  const isDark = useIsDarkTheme(themeVersion);

  const mapCenter = useMemo(() => {
    const equipLocs = filteredLocations.length > 0 ? filteredLocations : equipmentLocations;
    const allPoints: { lat: number; lng: number }[] = [
      ...equipLocs,
      ...teamHQLocations,
    ];
    if (allPoints.length === 0) return { lat: 39.8283, lng: -98.5795 };
    const avgLat = allPoints.reduce((sum, loc) => sum + loc.lat, 0) / allPoints.length;
    const avgLng = allPoints.reduce((sum, loc) => sum + loc.lng, 0) / allPoints.length;
    return { lat: avgLat, lng: avgLng };
  }, [filteredLocations, equipmentLocations, teamHQLocations]);

  // One-time warning when the Map ID is missing — Advanced Markers are not
  // available without it and Google will silently render legacy markers.
  useEffect(() => {
    if (!mapId && !warnedNoMapId) {
      warnedNoMapId = true;
      logger.warn(
        'Fleet Map: GOOGLE_MAPS_MAP_ID is not configured. Vector maps and Advanced Markers are disabled. ' +
          'Set the GOOGLE_MAPS_MAP_ID secret on the public-google-maps-key edge function.',
      );
    }
  }, [mapId]);

  if (mapsAuthError) {
    return <MapsAuthFailureCard failure={mapsAuthError} />;
  }

  return (
    <div className="relative h-full w-full">
      <APIProvider
        apiKey={googleMapsKey}
        libraries={['places', 'marker']}
        solutionChannel="GMP_visgl_rgmlibrary_v1_default"
      >
        <Map
          // mapId is required for Advanced Markers; when null the markers fall
          // back to legacy red pins (with a deprecation warning) but the rest
          // of the component still works.
          mapId={mapId ?? undefined}
          defaultCenter={mapCenter}
          defaultZoom={totalMarkerCount === 1 ? 14 : totalMarkerCount > 0 ? 6 : 4}
          // colorScheme follows the app theme; with a Cloud-bound style on the
          // Map ID, the basemap can render an EquipQR-branded dark palette.
          colorScheme={isDark ? 'DARK' : 'LIGHT'}
          gestureHandling="greedy"
          disableDefaultUI={false}
          zoomControl={true}
          streetViewControl={false}
          mapTypeControl={true}
          fullscreenControl={true}
          style={{ width: '100%', height: '100%' }}
        >
          <MapContent
            filteredLocations={filteredLocations}
            fitControl={fitControl}
            sourceControl={sourceControl}
            teamHQLocations={teamHQLocations}
            focusEquipmentId={focusEquipmentId}
            onEquipmentSelectionChange={onEquipmentSelectionChange}
          />
        </Map>
      </APIProvider>
    </div>
  );
};
