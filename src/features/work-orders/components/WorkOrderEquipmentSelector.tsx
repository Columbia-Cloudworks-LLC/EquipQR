import React, { useMemo, useState } from 'react';
import { Forklift, Clock, Edit, Plus, Search, ChevronDown, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { WorkOrderFormData } from '@/features/work-orders/hooks/useWorkOrderForm';
import { useEquipmentCurrentWorkingHours, useUpdateEquipmentWorkingHours } from '@/features/equipment/hooks/useEquipmentWorkingHours';
import { QuickEquipmentForm } from '@/features/equipment/components/QuickEquipmentForm';
import type { EquipmentSelectorItem } from '@/features/work-orders/types/workOrderEquipment';
import { filterEquipmentSelectorItems } from '@/features/work-orders/utils/filterEquipmentSelectorItems';
import { cn } from '@/lib/utils';
import { HoursQuickDeltas } from '@/features/equipment/components/HoursQuickDeltas';

type EquipmentMode = 'select' | 'create';

interface WorkOrderEquipmentSelectorProps {
  values: Pick<Partial<WorkOrderFormData>, 'equipmentId'>;
  errors: Record<string, string>;
  setValue: <K extends keyof WorkOrderFormData>(field: K, value: WorkOrderFormData[K]) => void;
  preSelectedEquipment?: EquipmentSelectorItem;
  allEquipment: EquipmentSelectorItem[];
  isEditMode: boolean;
  isEquipmentPreSelected: boolean;
  /**
   * Function to check if user can create equipment for a specific team.
   * If not provided, quick equipment creation will be disabled.
   */
  canCreateEquipmentForTeam?: (teamId: string) => boolean;
  /**
   * Called when new equipment is successfully created via quick entry.
   */
  onEquipmentCreated?: (equipmentId: string) => void;
  /**
   * Whether user has any teams they can create equipment for.
   * If false, the "New equipment" action won't be shown.
   */
  canCreateEquipment?: boolean;
  /** Hide the "update equipment hours" block (Log Completed has its own reading field). */
  hideWorkingHours?: boolean;
  /** Rendered beside the label (rapid-entry pin toggle). */
  labelAction?: React.ReactNode;
}

/**
 * Utility function to get the display text for equipment location.
 * Returns the last known location name, fallback location, or 'Unknown location'.
 */
const getEquipmentLocationDisplay = (equipment: EquipmentSelectorItem): string => {
  return equipment.last_known_location?.name || equipment.location || 'Unknown location';
};

const formatEquipmentTriggerLabel = (equipment: EquipmentSelectorItem): string => {
  return `${equipment.name}${equipment.serial_number ? ` • ${equipment.serial_number}` : ''}`;
};

const EquipmentOptionDetails: React.FC<{ equipment: EquipmentSelectorItem }> = ({ equipment }) => {
  const locationDisplay = getEquipmentLocationDisplay(equipment);

  return (
    <div className="flex min-w-0 flex-col gap-0.5 py-1 text-left">
      <span className="font-medium">{equipment.name}</span>
      <span className="text-xs text-muted-foreground">
        {[equipment.manufacturer, equipment.model].filter(Boolean).join(' ')}
        {equipment.serial_number ? ` • S/N: ${equipment.serial_number}` : ''}
        {equipment.working_hours != null ? ` • ${equipment.working_hours.toLocaleString()} hrs` : ''}
      </span>
      <span className="text-xs text-muted-foreground">
        {equipment.team?.name || 'No team'} • {locationDisplay}
      </span>
    </div>
  );
};

const WorkingHoursSection: React.FC<{
  equipmentId: string;
}> = ({ equipmentId }) => {
  const [isUpdating, setIsUpdating] = useState(false);
  const [newHours, setNewHours] = useState('');

  const { data: currentHours } = useEquipmentCurrentWorkingHours(equipmentId);
  const updateWorkingHours = useUpdateEquipmentWorkingHours();

  const handleUpdateClick = () => {
    setIsUpdating(true);
    setNewHours(currentHours?.toString() || '');
  };

  const handleSave = () => {
    const hoursValue = parseFloat(newHours);
    if (Number.isFinite(hoursValue) && hoursValue >= 0) {
      // This control saves immediately. Do not write the reading a second time on submit.
      updateWorkingHours.mutate({
        equipmentId,
        newHours: hoursValue,
        updateSource: 'work_order',
      });
      setIsUpdating(false);
    }
  };

  const handleCancel = () => {
    setIsUpdating(false);
    setNewHours('');
  };

  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-medium">Equipment Hours</span>
        </div>
        {!isUpdating && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleUpdateClick}
            className="h-7 px-2"
          >
            <Edit className="mr-1 h-3 w-3" />
            Update
          </Button>
        )}
      </div>

      {isUpdating ? (
        <div className="mt-2 space-y-2">
          <Input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.1"
            value={newHours}
            onChange={(e) => setNewHours(e.target.value)}
            placeholder="Enter equipment hours"
            aria-label="Equipment hours"
            className="h-8"
          />
          <HoursQuickDeltas value={newHours} currentHours={currentHours} onChange={setNewHours} />
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={handleSave} disabled={updateWorkingHours.isPending}>
              Save
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={handleCancel}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-1 text-sm text-muted-foreground">
          Current: {currentHours != null ? `${currentHours} hours` : '—'}
        </div>
      )}
    </div>
  );
};

export const WorkOrderEquipmentSelector: React.FC<WorkOrderEquipmentSelectorProps> = ({
  values,
  errors,
  setValue,
  preSelectedEquipment,
  allEquipment,
  isEditMode,
  isEquipmentPreSelected,
  canCreateEquipmentForTeam,
  onEquipmentCreated,
  canCreateEquipment = false,
  hideWorkingHours = false,
  labelAction,
}) => {
  const [mode, setMode] = useState<EquipmentMode>('select');
  const [equipmentSearchOpen, setEquipmentSearchOpen] = useState(false);
  const searchInput = React.useRef<HTMLInputElement>(null);
  const [equipmentSearchQuery, setEquipmentSearchQuery] = useState('');
  const selectedEquipment = allEquipment.find((equipment) => equipment.id === values.equipmentId);

  const filteredSearchEquipment = useMemo(
    () => filterEquipmentSelectorItems(allEquipment, equipmentSearchQuery),
    [allEquipment, equipmentSearchQuery],
  );

  const handleEquipmentCreated = (equipmentId: string) => {
    if (equipmentId !== values.equipmentId) setValue('equipmentWorkingHours', undefined);
    setValue('equipmentId', equipmentId);
    setMode('select');
    onEquipmentCreated?.(equipmentId);
  };

  const handleSearchDialogOpenChange = (open: boolean) => {
    setEquipmentSearchOpen(open);
    if (!open) {
      setEquipmentSearchQuery('');
    }
  };

  const handleSearchSelect = (equipmentId: string) => {
    if (equipmentId !== values.equipmentId) setValue('equipmentWorkingHours', undefined);
    setValue('equipmentId', equipmentId);
    handleSearchDialogOpenChange(false);
  };

  if (isEquipmentPreSelected) {
    const equipment = preSelectedEquipment;
    if (!equipment) return null;

    const locationDisplay = getEquipmentLocationDisplay(equipment);

    return (
      <div className="space-y-2">
        <Label>Equipment</Label>
        {/* Name and badge share one line; details wrap below so the narrow column stays readable. */}
        <div className="rounded-md border bg-muted/50 p-3">
          <div className="flex items-center gap-2">
            <Forklift className="h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1 font-medium">{equipment.name}</div>
            <Badge variant="secondary" className="shrink-0 text-xs">
              {isEditMode ? 'Current' : 'Selected'}
            </Badge>
          </div>
          <div className="mt-1 break-words text-sm text-muted-foreground">
            {[equipment.manufacturer, equipment.model].filter(Boolean).join(' ')}
            {equipment.serial_number ? ` • S/N: ${equipment.serial_number}` : ''}
            {equipment.working_hours != null ? ` • ${equipment.working_hours.toLocaleString()} hrs` : ''}
          </div>
          <div className="break-words text-sm text-muted-foreground">
            {equipment.team?.name || 'No team'} • {locationDisplay}
          </div>
        </div>
        {!hideWorkingHours && <WorkingHoursSection key={equipment.id} equipmentId={equipment.id} />}
      </div>
    );
  }

  const showCreateOption = canCreateEquipment && canCreateEquipmentForTeam && !isEditMode;

  const handleCreateNew = () => {
    handleSearchDialogOpenChange(false);
    setMode('create');
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="work-order-equipment-select">Equipment *</Label>
        {labelAction}
      </div>

      {mode === 'select' && (
        <div className="space-y-2">
          <Button
            id="work-order-equipment-select"
            type="button"
            variant="outline"
            aria-haspopup="dialog"
            aria-label={selectedEquipment ? `Equipment: ${formatEquipmentTriggerLabel(selectedEquipment)}. Change` : 'Select equipment'}
            onClick={() => setEquipmentSearchOpen(true)}
            className={cn(
              'h-auto min-h-11 w-full justify-start gap-2 px-3 text-left font-normal',
              !selectedEquipment && 'text-muted-foreground',
            )}
          >
            <Search className="h-4 w-4 shrink-0 opacity-60" aria-hidden />
            <span className="min-w-0 flex-1 whitespace-normal wrap-anywhere">
              {selectedEquipment ? (
                <>
                  <span className="block">{selectedEquipment.name}</span>
                  {selectedEquipment.serial_number && (
                    <span className="block font-mono text-xs text-muted-foreground">S/N {selectedEquipment.serial_number}</span>
                  )}
                </>
              ) : 'Select equipment'}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden />
          </Button>

          <Dialog open={equipmentSearchOpen} onOpenChange={handleSearchDialogOpenChange} modal>
            <DialogContent nested className="overflow-y-auto max-sm:flex max-sm:h-dvh max-sm:max-h-dvh max-sm:flex-col max-sm:px-4 sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Choose equipment</DialogTitle>
                <DialogDescription className="sr-only">
                  Search, then pick the equipment for this work order.
                </DialogDescription>
              </DialogHeader>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  ref={searchInput}
                  placeholder="Search equipment..."
                  value={equipmentSearchQuery}
                  onChange={(event) => setEquipmentSearchQuery(event.target.value)}
                  className="pl-9 pr-12"
                  aria-label="Search equipment"
                />
                {equipmentSearchQuery && (
                  <Button type="button" variant="ghost" size="icon" aria-label="Clear equipment search"
                    className="absolute right-0 top-1/2 size-11 -translate-y-1/2"
                    onClick={() => {
                      setEquipmentSearchQuery('');
                      searchInput.current?.focus();
                    }}>
                    <X className="size-4" aria-hidden />
                  </Button>
                )}
              </div>

              <div className="min-h-32 flex-1 space-y-1 overflow-y-auto overscroll-contain rounded-md border p-2 sm:max-h-96">
                {filteredSearchEquipment.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    {allEquipment.length === 0
                      ? 'No equipment available'
                      : 'No equipment found matching your search'}
                  </p>
                ) : (
                  filteredSearchEquipment.map((equipment) => (
                    <button
                      key={equipment.id}
                      type="button"
                      aria-label={`Select ${equipment.name}`}
                      onClick={() => handleSearchSelect(equipment.id)}
                      className={cn(
                        'w-full rounded-md px-2 py-2 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                        values.equipmentId === equipment.id && 'bg-muted/50',
                      )}
                    >
                      <EquipmentOptionDetails equipment={equipment} />
                    </button>
                  ))
                )}
              </div>

              {showCreateOption ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11 w-full justify-start"
                  onClick={handleCreateNew}
                >
                  <Plus className="mr-2 h-4 w-4" aria-hidden />
                  New equipment
                </Button>
              ) : null}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => handleSearchDialogOpenChange(false)}>
                  Cancel
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {errors.equipmentId && (
            <p className="text-sm text-destructive">{errors.equipmentId}</p>
          )}
          {values.equipmentId && !hideWorkingHours && (
            <WorkingHoursSection key={values.equipmentId} equipmentId={values.equipmentId} />
          )}
        </div>
      )}

      {mode === 'create' && canCreateEquipmentForTeam && (
        <QuickEquipmentForm
          onEquipmentCreated={handleEquipmentCreated}
          onCancel={() => setMode('select')}
          canCreateForTeam={canCreateEquipmentForTeam}
        />
      )}
    </div>
  );
};
