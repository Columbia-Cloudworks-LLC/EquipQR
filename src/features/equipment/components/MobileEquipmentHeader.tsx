import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, CopyPlus, QrCode, MapPin, Calendar, Trash2, Clock, ChevronRight } from 'lucide-react';
import { Tables } from '@/integrations/supabase/types';
import { getEquipmentStatusColor, EQUIPMENT_STATUS_OPTIONS } from '@/features/equipment/utils/equipmentHelpers';
import { getCustomAttributeString } from '@/features/equipment/utils/getEquipmentCardDisplayModel';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { getEquipmentViewTransitionStyle } from '@/features/equipment/transitions/equipmentViewTransitionNames';
import { useEquipmentCardTransitionState } from '@/features/equipment/transitions/useEquipmentCardTransitionState';

type Equipment = Tables<'equipment'>;

interface MobileEquipmentHeaderProps {
  equipment: Equipment;
  onShowQRCode?: () => void;
  canDelete?: boolean;
  onDelete?: () => void;
  onShowWorkingHours?: () => void;
  /** Opens the create form prefilled with this unit's specs (issue #1643). */
  onAddAnotherLikeThis?: () => void;
}

const MobileEquipmentHeader: React.FC<MobileEquipmentHeaderProps> = ({
  equipment,
  onShowQRCode,
  canDelete = false,
  onDelete,
  onShowWorkingHours,
  onAddAnotherLikeThis,
}) => {
  const navigate = useNavigate();
  const { formatDate } = useFormatTimestamp();
  const { activeEquipmentId } = useEquipmentCardTransitionState();
  const isTransitionActive = activeEquipmentId === equipment.id;

  const unitNumber = getCustomAttributeString(equipment.custom_attributes, 'unit_number');
  const qrTag = getCustomAttributeString(equipment.custom_attributes, 'qr_tag');

  return (
    <div className="space-y-4">
      {/* Navigation and Actions */}
      <div className="flex items-center justify-between">
        <Button 
          variant="ghost"
          size="sm"
          onClick={() => navigate('/dashboard/equipment')}
          className="min-h-[44px] -ml-2 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Equipment
        </Button>
        <div className="flex items-center gap-2">
          {onAddAnotherLikeThis && (
            <Button size="sm" variant="outline" className="min-h-[44px] px-3" onClick={onAddAnotherLikeThis} aria-label="Add another like this">
              <CopyPlus className="h-4 w-4" />
            </Button>
          )}
          <Button size="sm" variant="outline" className="min-h-[44px] px-3" disabled={!onShowQRCode} onClick={onShowQRCode} aria-label="Show QR code">
            <QrCode className="h-4 w-4" />
          </Button>
          {canDelete && onDelete && (
            <Button size="sm" variant="destructive" className="min-h-[44px] px-3" onClick={onDelete} aria-label="Delete equipment">
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Equipment Title */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <h1
            className="text-2xl font-bold leading-tight"
            style={getEquipmentViewTransitionStyle('name', isTransitionActive)}
          >
            {equipment.name}
          </h1>
          <Badge className={`${getEquipmentStatusColor(equipment.status || 'active')} rounded-full px-2 py-0.5 text-xs`} variant="outline">
            {EQUIPMENT_STATUS_OPTIONS.find(opt => opt.value === equipment.status)?.label || 'Active'}
          </Badge>
          {unitNumber && (
            <Badge variant="secondary" className="rounded-full px-2 py-0.5 text-xs font-mono font-medium">
              Unit #{unitNumber}
            </Badge>
          )}
        </div>
        <div style={getEquipmentViewTransitionStyle('meta', isTransitionActive)}>
          <p className="text-sm text-muted-foreground">
            {equipment.manufacturer} {equipment.model}
          </p>
          <div className="flex items-center gap-2 flex-wrap text-sm text-muted-foreground">
            <span>S/N: {equipment.serial_number}</span>
            {qrTag && (
              <>
                <span aria-hidden="true">•</span>
                <span className="inline-flex items-center gap-1 font-mono text-xs bg-muted/80 text-foreground/90 px-1.5 py-0.5 rounded border border-border/60">
                  <QrCode className="h-3 w-3 text-primary" aria-hidden="true" />
                  Tag #{qrTag}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Quick Info Cards */}
      <div className="grid grid-cols-2 gap-2">
        {/* Working Hours KPI */}
        {onShowWorkingHours && (
          <button
            type="button"
            onClick={onShowWorkingHours}
            aria-label={`Working hours: ${equipment.working_hours?.toLocaleString() || '0'}. Tap to log hours.`}
            className="col-span-2 flex items-center gap-3 p-3 bg-muted/50 rounded-lg hover:bg-muted/70 transition-colors text-left w-full min-h-[44px] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            style={getEquipmentViewTransitionStyle('hours', isTransitionActive)}
          >
            <Clock className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Working Hours</p>
              <p className="text-sm text-muted-foreground">
                {equipment.working_hours?.toLocaleString() || '0'} hours
                <span className="ml-2 text-muted-foreground">Tap to log</span>
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
          </button>
        )}
        
        <div
          className="flex items-center gap-2 p-2 bg-muted/50 rounded-lg"
          style={getEquipmentViewTransitionStyle('location', isTransitionActive)}
        >
          <MapPin className="h-4 w-4 text-muted-foreground flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium">Location</p>
            <p className="text-sm text-muted-foreground break-words">{equipment.location}</p>
          </div>
        </div>
        
        <div className="flex items-center gap-2 p-2 bg-muted/50 rounded-lg">
          <Calendar className="h-4 w-4 text-muted-foreground flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium">Last Maintenance</p>
            <p className="text-sm text-muted-foreground">
              {equipment.last_maintenance ? formatDate(equipment.last_maintenance) : '—'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MobileEquipmentHeader;