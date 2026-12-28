import React from 'react';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Users, AlertTriangle, Info } from "lucide-react";
import { WorkOrderFormData } from '@/features/work-orders/hooks/useWorkOrderForm';
import { useWorkOrderAssignmentOptions } from '@/features/work-orders/hooks/useWorkOrderAssignment';
import { WorkOrderAssigneeSelectItems } from '@/features/work-orders/components/WorkOrderAssigneeSelectItems';

interface WorkOrderAssignmentProps {
  values: Pick<WorkOrderFormData, 'assigneeId'>;
  errors: Partial<Record<'assigneeId', string>>;
  setValue: <K extends keyof WorkOrderFormData>(field: K, value: WorkOrderFormData[K]) => void;
  organizationId: string;
  equipmentId?: string;
  /** Field label; Log Completed calls the assignee "Performed by". */
  label?: string;
  /** Rendered beside the label (rapid-entry pin toggle). */
  labelAction?: React.ReactNode;
  /** Shown under the select, e.g. who an unassigned logged record is filed under. */
  hint?: string;
}

export const WorkOrderAssignment: React.FC<WorkOrderAssignmentProps> = ({
  values,
  errors,
  setValue,
  organizationId,
  equipmentId,
  label = 'Assignee',
  labelAction,
  hint,
}) => {
  const { assignmentOptions, isLoading: isLoadingMembers, error: assignmentError, equipmentHasNoTeam, teamName } = useWorkOrderAssignmentOptions(organizationId, equipmentId);
  
  // A carried-over (pinned) assignee may not belong to the newly selected
  // equipment's team. Clear it instead of letting the save fail validation.
  const { assigneeId } = values;
  React.useEffect(() => {
    if (!equipmentId || isLoadingMembers || assignmentError || !assigneeId) return;
    if (!assignmentOptions.some((option) => option.id === assigneeId)) {
      setValue('assigneeId', null);
    }
  }, [equipmentId, isLoadingMembers, assignmentError, assigneeId, assignmentOptions, setValue]);

  const handleAssigneeChange = (userId: string) => {
    // "unassigned" is a special value meaning no assignee
    setValue('assigneeId', userId === 'unassigned' ? null : userId);
  };

  // Show eligibility as groups in the list instead of explaining it in a hint.
  const adminOptions = assignmentOptions.filter((option) => option.role === 'owner' || option.role === 'admin');
  const teamOptions = assignmentOptions.filter((option) => option.role !== 'owner' && option.role !== 'admin');
  const needsEquipment = !equipmentId;

  const isAssignmentBlocked = equipmentHasNoTeam && equipmentId && adminOptions.length === 0;

  return (
    <div className="space-y-3">
        {teamName && (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <Label className="text-muted-foreground">Team</Label>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Info className="h-3.5 w-3.5 text-muted-foreground" />
                </TooltipTrigger>
                <TooltipContent>Team is inherited from the selected equipment</TooltipContent>
              </Tooltip>
            </div>
            <div className="flex items-center gap-2 px-3 py-2 rounded-md border bg-muted/40 text-sm">
              <Users className="h-4 w-4 text-muted-foreground" />
              <span>{teamName}</span>
            </div>
          </div>
        )}

        {isAssignmentBlocked ? (
          <Alert variant="default" className="border-warning/30 bg-warning/10 dark:border-warning/50 dark:bg-warning/15">
            <AlertTriangle className="h-4 w-4 text-warning" />
            <AlertDescription className="text-warning dark:text-warning">
              This equipment has no team. No owners or admins are available to select. Check your connection or assign a team to the equipment.
            </AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="work-order-assignee">{label}</Label>
              {labelAction}
            </div>
            {assignmentError && (
              <p className="text-sm text-destructive">Couldn’t load people for this equipment. Check your connection and select the equipment again.</p>
            )}
            <Select
              value={needsEquipment ? '' : values.assigneeId || 'unassigned'}
              onValueChange={handleAssigneeChange}
              disabled={needsEquipment || isLoadingMembers}
            >
              <SelectTrigger id="work-order-assignee">
                <SelectValue
                  placeholder={needsEquipment ? 'Choose equipment first' : isLoadingMembers ? 'Loading...' : 'Select assignee...'}
                />
              </SelectTrigger>
              <SelectContent>
                {/* Unassigned option */}
                <SelectItem value="unassigned">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    <span>Unassigned</span>
                  </div>
                </SelectItem>
                
                {teamOptions.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>{teamName ?? 'Equipment team'}</SelectLabel>
                    <WorkOrderAssigneeSelectItems options={teamOptions} />
                  </SelectGroup>
                )}
                {adminOptions.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Admins</SelectLabel>
                    <WorkOrderAssigneeSelectItems options={adminOptions} />
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
            {errors.assigneeId && (
              <p className="text-sm text-destructive">{errors.assigneeId}</p>
            )}
            {equipmentHasNoTeam && <p className="text-xs text-muted-foreground">Only owners and admins can be selected for equipment without a team.</p>}
            {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
          </div>
        )}
    </div>
  );
};




