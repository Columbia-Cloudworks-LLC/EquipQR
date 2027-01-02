import { isSingleUserShop } from '@/utils/singleUserShop';
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { EquipmentService } from '@/features/equipment/services/EquipmentService';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import {
  buildEquipmentFormDefaultValues,
  toEquipmentCreateData,
} from '@/features/equipment/utils/equipmentFormMappers';
import { useQueryClient } from '@tanstack/react-query';
import TeamPickerWithCreate from '@/features/teams/components/TeamPickerWithCreate';

interface CreateFirstEquipmentStepProps {
  defaultTeamId?: string;
  onEquipmentCreated: (equipmentId: string, equipmentName: string) => void;
}

export const CreateFirstEquipmentStep: React.FC<CreateFirstEquipmentStepProps> = ({
  defaultTeamId = '',
  onEquipmentCreated,
}) => {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  // Reuse the same primary key after a lost response for this organization’s setup step.
  const [machineId] = useState(() => crypto.randomUUID());
  const [saveFailed, setSaveFailed] = useState(false);
  const queryClient = useQueryClient();

  const isOnline = useBrowserOnline();
  const [installationDate, setInstallationDate] = useState('');
  const [chosenTeam, setTeamId] = useState<string>();
  const [creatingTeam, setCreatingTeam] = useState(false);
  const teamId = chosenTeam ?? defaultTeamId;
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [unitNumber, setUnitNumber] = useState('');
  const [location, setLocation] = useState('');
  const [status, setStatus] = useState<'active' | 'maintenance' | 'inactive'>('active');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validate = () => {
    const next: Record<string, string> = {};
    if (!teamId) next.team_id = 'Select or create a team';
    if (!manufacturer.trim()) next.manufacturer = 'Manufacturer is required';
    if (!model.trim()) next.model = 'Model is required';
    if (!serialNumber.trim()) next.serial_number = 'Serial number is required';
    if (!location.trim()) next.location = 'Location is required';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline || !installationDate || creatingTeam || isSubmitting || !validate() || !currentOrganization?.id || !user?.id) {
      return;
    }

    setSaveFailed(false);
    setIsSubmitting(true);
    try {
      const name = `${manufacturer.trim()} ${model.trim()}`.trim();
      // This step needs a persisted ID to generate the next screen's QR label.
      const result = await EquipmentService.create(currentOrganization.id,
        toEquipmentCreateData({
          ...buildEquipmentFormDefaultValues(),
          name,
          manufacturer: manufacturer.trim(),
          model: model.trim(),
          serial_number: serialNumber.trim(),
          custom_attributes: unitNumber.trim() ? { unit_number: unitNumber.trim() } : {},
          status,
          location: location.trim(),
          installation_date: installationDate,
          notes: '',
          team_id: teamId,
        }),
        machineId,
      );

      if (!result.success || !result.data?.id) {
        throw new Error('Failed to create equipment');
      }

      queryClient.invalidateQueries({ queryKey: ['equipment', currentOrganization.id] });
      for (const key of ['team-based-dashboard-stats', 'team-based-equipment', 'first-job']) {
        queryClient.invalidateQueries({ queryKey: [key, currentOrganization.id] });
      }

      onEquipmentCreated(result.data.id, result.data.name);
    } catch {
      setSaveFailed(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6" data-testid="onboarding-step-create-equipment">
      <TeamPickerWithCreate
        value={teamId}
        onChange={setTeamId}
        onCreateModeChange={setCreatingTeam}
        disabled={isSubmitting}
        requireTeam
        showBillingCallout={!isSingleUserShop(currentOrganization)}
        id="onboarding-equipment-team"
      />
      {errors.team_id && <p className="text-sm text-destructive">{errors.team_id}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="onboarding-manufacturer">Manufacturer *</Label>
          <Input
            id="onboarding-manufacturer"
            value={manufacturer}
            onChange={(e) => setManufacturer(e.target.value)}
          />
          {errors.manufacturer && (
            <p className="text-sm text-destructive">{errors.manufacturer}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="onboarding-model">Model *</Label>
          <Input
            id="onboarding-model"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
          {errors.model && <p className="text-sm text-destructive">{errors.model}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="onboarding-serial">Serial Number *</Label>
          <Input
            id="onboarding-serial" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            value={serialNumber}
            onChange={(e) => setSerialNumber(e.target.value)}
          />
          {errors.serial_number && (
            <p className="text-sm text-destructive">{errors.serial_number}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="onboarding-unit">Unit number or asset ID (optional)</Label>
          <Input id="onboarding-unit" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            placeholder="EX-014" value={unitNumber} onChange={e => setUnitNumber(e.target.value)} />
          <p className="text-sm text-muted-foreground">Enter your existing tag number for search. Print an EquipQR tag for scanning.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="onboarding-location">Location *</Label>
          <Input
            id="onboarding-location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Yard, job site, or address"
          />
          {errors.location && <p className="text-sm text-destructive">{errors.location}</p>}
        </div>
        <div className="space-y-2 md:col-span-2">
          <Label htmlFor="onboarding-installation">Installation date *</Label>
          <Input id="onboarding-installation" type="date" required value={installationDate}
            onChange={event => setInstallationDate(event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="onboarding-status">Status</Label>
          <Select value={status} onValueChange={(v: 'active' | 'maintenance' | 'inactive') => setStatus(v)}>
            <SelectTrigger id="onboarding-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="maintenance">Maintenance</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-sm text-sm text-muted-foreground">
          {creatingTeam ? 'Create and select the team or cancel before continuing.'
            : isSingleUserShop(currentOrganization) ? 'Keep your own equipment in My shop or choose a customer team for billing.'
            : 'You can change the team above without losing these details.'}
        </p>
        {saveFailed && isOnline && (
          <p role="alert" className="text-sm text-destructive">
            We couldn’t confirm the save. Your entries are still here. Check your connection and try again.
          </p>
        )}
        {!isOnline && <p role="status" className="text-sm">Reconnect to save this machine and create its QR label. Keep this page open to retain your entries.</p>}
        <Button type="submit" disabled={!isOnline || isSubmitting || creatingTeam}>
          {isSubmitting ? 'Saving…' : 'Save machine'}
        </Button>
      </div>
    </form>
  );
};
