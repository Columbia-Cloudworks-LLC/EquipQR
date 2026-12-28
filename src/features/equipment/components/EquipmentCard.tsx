import React from 'react';
import type { EquipmentClassification } from '../types/equipment';
import { ownershipLabel } from '../utils/classification';
import { useNavigate } from 'react-router-dom';
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { QrCode, MapPin, Calendar, Forklift, Clock } from 'lucide-react';
import { cn } from "@/lib/utils";
import { getEquipmentCardDisplayModel } from "@/features/equipment/utils/getEquipmentCardDisplayModel";
import { getEquipmentCardPmReadout } from "@/features/equipment/utils/getEquipmentCardPmReadout";
import { useUserSettings } from '@/hooks/useUserSettings';
import { getEquipmentStatusRailClass, getEquipmentStatusBackgroundTint } from "@/lib/status-colors";
import { PendingSyncBadge } from '@/features/offline-queue/components/PendingSyncBadge';
import PMStatusIndicator from './PMStatusIndicator';
import { EquipmentCardGridView } from './EquipmentCardGridView';
import { EquipmentCardWorkOrderMenu } from './EquipmentCardWorkOrderMenu';
import type { EquipmentPMStatus } from '@/features/equipment/hooks/useEquipmentPMStatus';
import type { MergedEquipment } from '@/features/equipment/hooks/useOfflineMergedEquipment';
import { isOfflineEquipmentId } from '@/features/equipment/hooks/useOfflineMergedEquipment';
import { toast } from 'sonner';
import { displayableImageSrc } from '@/services/imageUploadService';
import { getEquipmentViewTransitionStyle } from '@/features/equipment/transitions/equipmentViewTransitionNames';
import { useEquipmentCardTransition } from '@/features/equipment/transitions/useEquipmentCardTransition';

interface Equipment extends EquipmentClassification {
  id: string;
  name: string;
  manufacturer: string;
  model: string;
  serial_number: string;
  service_released_at?: string | null;
  status: string;
  location: string;
  last_maintenance?: string | null;
  image_url?: string | null;
  default_pm_template_id?: string | null;
  working_hours?: number | null;
  /** Raw JSON column; only string entries such as `unit_number` are read for display. */
  custom_attributes?: unknown;
  // Populated by EquipmentService from the `team:team_id(id, name)` join.
  team_name?: string;
}

export type EquipmentViewMode = 'grid' | 'table';

/** Above-the-fold cutoff for eager image loading (matches WorkOrdersList). */
export const EQUIPMENT_ABOVE_FOLD_IMAGE_COUNT = 6;

interface EquipmentCardProps {
  equipment: Equipment;
  onShowQRCode: (id: string) => void;
  viewMode?: EquipmentViewMode;
  pmStatus?: EquipmentPMStatus;
  /** List/grid index — first N cards load images eagerly to avoid lazy-load intervention warnings. */
  listIndex?: number;
}

const EquipmentCard: React.FC<EquipmentCardProps> = ({
  equipment,
  onShowQRCode,
  viewMode = 'grid',
  pmStatus,
  listIndex = 0,
}) => {
  const navigate = useNavigate();
  const { beginTransition, activeEquipmentId } = useEquipmentCardTransition();
  const { settings } = useUserSettings();
  const display = getEquipmentCardDisplayModel(equipment, settings);
  const pmReadout = getEquipmentCardPmReadout(pmStatus);
  const statusRailClass = getEquipmentStatusRailClass(equipment.status);
  const statusTintClass = viewMode === 'grid' ? getEquipmentStatusBackgroundTint(equipment.status) : '';
  const imageLoading =
    listIndex < EQUIPMENT_ABOVE_FOLD_IMAGE_COUNT ? ('eager' as const) : ('lazy' as const);
  const resolvedImageSrc = displayableImageSrc(equipment.image_url);
  const isTransitionActive = activeEquipmentId === equipment.id;

  const handleCardClick = () => {
    // Equipment created offline opens from the offline queue, so its team and
    // PM template can be set before it syncs.
    void beginTransition({
      equipmentId: equipment.id,
      to: `/dashboard/equipment/${equipment.id}`,
    });
  };

  const handleQRClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isOfflineEquipmentId(equipment.id)) {
      toast.info('Pending sync', {
        description: 'QR codes are generated after the equipment syncs.',
      });
      return;
    }
    onShowQRCode(equipment.id);
  };

  const handleQuickAction = (e: React.MouseEvent, path: string) => {
    e.stopPropagation();
    if (isOfflineEquipmentId(equipment.id)) {
      toast.info('Pending sync', {
        description: 'This action will be available after the equipment syncs.',
      });
      return;
    }
    navigate(path);
  };

  return (
    <Card
      className={cn(
        "relative min-w-0 w-full max-w-full overflow-hidden cursor-pointer cv-auto-lg",
        "hover:bg-muted/50 transition-colors duration-normal",
        statusRailClass && "relative",
        statusTintClass,
        viewMode === 'grid' && "flex flex-col md:h-full"
      )}
      style={getEquipmentViewTransitionStyle('shell', isTransitionActive)}
      data-equipment-id={equipment.id}
      {...(isTransitionActive ? { 'data-equipment-transition-active': '' } : {})}
      role="presentation"
      onClick={handleCardClick}
    >
      {/* Native details control is a sibling of QR/actions; its click bubbles to the card. */}
      <button
        type="button"
        className="absolute inset-0 z-10 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        aria-label={`Open equipment ${equipment.name}`}
      />
      {statusRailClass ? (
        <div
          className={cn('pointer-events-none absolute inset-y-0 left-0 z-10 w-1 rounded-l-lg', statusRailClass)}
          aria-hidden
        />
      ) : null}
      {/* Mobile: compact list row — no side action rail so content stays within viewport */}
      <div className="md:hidden">
        <div className="grid min-w-0 grid-cols-[4.5rem_1fr_auto] gap-x-2.5 gap-y-0.5 p-3">
          <div className="row-span-4 self-center">
            <div
              className="relative aspect-[4/5] w-full overflow-hidden rounded-md bg-muted"
              style={getEquipmentViewTransitionStyle('image', isTransitionActive)}
            >
              {resolvedImageSrc ? (
                <img
                  src={resolvedImageSrc}
                  alt={display.imageAlt}
                  className="absolute inset-0 h-full w-full object-cover"
                  loading={imageLoading}
                  decoding="async"
                  onError={(e) => {
                    e.currentTarget.src = display.imageFallbackSrc;
                  }}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Forklift className="h-[45%] w-[45%] text-muted-foreground/50" />
                </div>
              )}
            </div>
          </div>

          <div className="col-start-2 row-start-1 flex min-w-0 items-center gap-1.5">
            <span
              className="truncate text-sm font-semibold leading-tight"
              style={getEquipmentViewTransitionStyle('name', isTransitionActive)}
            >
              {equipment.name}
            </span>
            {display.unitNumber ? (
              <Badge variant="secondary" className="flex-shrink-0 rounded-full px-1.5 py-0 text-[10px] font-mono font-medium">
                Unit #{display.unitNumber}
              </Badge>
            ) : null}
            {(equipment as MergedEquipment)._isPendingSync && (
              <PendingSyncBadge className="flex-shrink-0" />
            )}
          </div>

          <div className="col-start-3 row-start-1">
            <Button
              variant="ghost"
              size="icon"
              className="relative z-20 h-12 w-12 flex-shrink-0 -mr-1 text-muted-foreground hover:text-foreground"
              onClick={handleQRClick}
              aria-label={`Show QR code for ${equipment.name}`}
            >
              <QrCode className="h-4 w-4" />
            </Button>
          </div>

          <div className="col-start-2 row-start-2 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <Calendar className="h-3 w-3 flex-shrink-0" />
            <span className="truncate font-tabular">{display.lastMaintenanceMobileDisplay}</span>
          </div>

          <div className="col-start-2 row-start-3 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {equipment.ownership_type && <span className="text-xs font-medium">{ownershipLabel(equipment)}</span>}
            <PMStatusIndicator status={pmStatus} size="sm" />
            <span
              className="inline-flex flex-shrink-0 items-center gap-0.5 text-xs text-muted-foreground"
              style={getEquipmentViewTransitionStyle('hours', isTransitionActive)}
            >
              <Clock className="h-3 w-3" />
              {display.workingHoursShortText}
            </span>
          </div>

          <div
            className="col-start-2 row-start-4 flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
            style={getEquipmentViewTransitionStyle('location', isTransitionActive)}
          >
            <MapPin className="h-3 w-3 flex-shrink-0" />
            <span className="truncate">{equipment.location}</span>
          </div>

          <div className="relative z-20 col-start-3 row-start-4 self-end">
            {equipment.service_released_at ? (
              <span className="text-xs font-medium text-muted-foreground">Released</span>
            ) : (
              <EquipmentCardWorkOrderMenu
                equipmentId={equipment.id}
                pmStatus={pmStatus}
                onQuickAction={handleQuickAction}
                variant="icon"
              />
            )}
          </div>
        </div>
      </div>

      {/* Desktop grid view: NASA-punk telemetry card */}
      {viewMode === 'grid' && (
        <EquipmentCardGridView
          equipment={equipment}
          display={display}
          pmReadout={pmReadout}
          pmStatus={pmStatus}
          isPendingSync={(equipment as MergedEquipment)._isPendingSync}
          onQRClick={handleQRClick}
          onQuickAction={handleQuickAction}
          imageLoading={imageLoading}
          isTransitionActive={isTransitionActive}
        />
      )}
    </Card>
  );
};

export default EquipmentCard;
