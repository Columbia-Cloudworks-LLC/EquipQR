import { isSingleUserShop } from '@/utils/singleUserShop';

import React, { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { User, Users, UserCheck, AlertCircle } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { useOrganizationAdmins } from '@/features/organization/hooks/useOrganizationAdmins';
import { useTeams } from '@/features/teams/hooks/useTeamManagement';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';
import { useEquipmentById } from '@/features/equipment/hooks/useEquipment';
import { useOrganization } from '@/contexts/OrganizationContext';

import { WorkOrderLike } from '@/features/work-orders/utils/workOrderTypeConversion';
import { resolveWorkOrderAcceptanceAssigneeGate } from '@/features/work-orders/utils/workOrderAcceptanceAssigneeScope';

interface WorkOrderAcceptanceModalProps {
  open: boolean;
  onClose: () => void;
  workOrder: (WorkOrderLike & { updated_at?: string | null }) | null;
  organizationId: string;
  onAccept: (assigneeId?: string) => Promise<void>;
}

interface AssigneeOption {
  id: string;
  name: string;
  type: 'user' | 'leave_unassigned';
  role?: string;
}

const WorkOrderAcceptanceModal: React.FC<WorkOrderAcceptanceModalProps> = ({
  open,
  onClose,
  workOrder,
  organizationId,
  onAccept
}) => {
  const [selectedAssignee, setSelectedAssignee] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const assigneeSelectId = 'work-order-acceptance-assignee';
  const { user: currentUser } = useAuth();
  
  // Get organization data
  const online = useBrowserOnline();
  const [openedVersion, setOpenedVersion] = useState(workOrder?.updated_at);
  const changed = workOrder?.updated_at !== openedVersion || workOrder?.status !== 'submitted';
  const { data: organizationAdmins = [] } = useOrganizationAdmins(organizationId);
  const { data: teams = [] } = useTeams(organizationId);
  const { currentOrganization } = useOrganization();
  const { getUserTeamIds, isLoading: teamsLoading } = useTeamMembership();
  const isOrgAdmin = isOrgAdminRole(currentOrganization?.userRole);
  const teamsReady = isOrgAdmin || !teamsLoading;
  const equipmentId = workOrder?.equipment_id || workOrder?.equipmentId;
  const { data: equipment, isSuccess: equipmentSuccess, isPending: equipmentPending, isError: equipmentError } = useEquipmentById(
    organizationId,
    equipmentId,
    {
      userTeamIds: isOrgAdmin ? undefined : getUserTeamIds(),
      isOrgAdmin,
      enabled: teamsReady,
    },
  );
  const { showScopedAssigneeList, canSubmit: canSubmitAssignee } = resolveWorkOrderAcceptanceAssigneeGate({
    teamsReady,
    equipmentId,
    isSuccess: equipmentSuccess,
    isPending: equipmentPending,
    isError: equipmentError,
  });

  // Get current user info
  const isSingleUserOrg = isSingleUserShop(currentOrganization);
  const sameOrganization = currentOrganization?.id === organizationId;

  // Build assignee options based on equipment team assignment
  const buildAssigneeOptions = (): AssigneeOption[] => {
    const options: AssigneeOption[] = [
      { id: 'unassigned', name: 'Leave Unassigned', type: 'leave_unassigned' }
    ];

    // Add current user
    if (currentUser) {
      options.push({
        id: currentUser.id,
        name: 'Me',
        type: 'user'
      });
    }

    if (!showScopedAssigneeList) {
      return options;
    }

    if (equipment?.team_id) {
      // Equipment has team - show team members
      const equipmentTeam = teams.find(t => t.id === equipment.team_id);
      if (equipmentTeam?.members) {
        // Add team managers
        const teamManagers = equipmentTeam.members
          .filter(m => m.role === 'manager' && m.user_id !== currentUser?.id)
          .map(m => ({
            id: m.user_id,
            name: m.profiles?.name ?? 'Unknown',
            type: 'user' as const,
            role: 'Team Manager'
          }));

        // Add team technicians
        const teamTechnicians = equipmentTeam.members
          .filter(m => m.role === 'technician' && m.user_id !== currentUser?.id)
          .map(m => ({
            id: m.user_id,
            name: m.profiles?.name ?? 'Unknown',
            type: 'user' as const,
            role: 'Team Technician'
          }));

        options.push(...teamManagers, ...teamTechnicians);
      }
    } else {
      // No team assigned - show organization admins
      const orgAdmins = organizationAdmins
        .filter(admin => admin.id !== currentUser?.id)
        .map(admin => ({
          id: admin.id,
          name: admin.name,
          type: 'user' as const,
          role: admin.role === 'owner' ? 'Organization Owner' : 'Organization Admin'
        }));

      options.push(...orgAdmins);
    }

    // Remove duplicates based on ID
    const uniqueOptions = options.filter((option, index, self) => 
      index === self.findIndex(o => o.id === option.id)
    );

    return uniqueOptions;
  };

  const assigneeOptions = buildAssigneeOptions();

  const canAccept = !isSubmitting && !changed && sameOrganization && !!currentUser &&
    (isSingleUserOrg || (canSubmitAssignee && assigneeOptions.some(option => option.id === selectedAssignee)));

  const handleAccept = async () => {
    if (!canAccept) return;
    setIsSubmitting(true);
    try {
      const assigneeId = isSingleUserOrg ? currentUser.id :
        selectedAssignee === 'unassigned' ? undefined : selectedAssignee;
      await onAccept(assigneeId);
      onClose();
    } catch {
      // The mutation owns the error message. Leave the selection available for retry.
    } finally {
      setIsSubmitting(false);
    }
  };

  React.useEffect(() => {
    if (!open) {
      setOpenedVersion(workOrder?.updated_at);
      setSelectedAssignee('');
    }
  }, [open, workOrder?.updated_at]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !isSubmitting) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserCheck className="h-5 w-5" />
            Accept Work Order
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <Card>
            <CardContent standalone>
              <div className="space-y-2">
                <h4 className="font-medium">{workOrder?.title}</h4>
                <p className="text-sm text-muted-foreground line-clamp-2">
                  {workOrder?.description}
                </p>
              </div>
            </CardContent>
          </Card>

          {changed || !sameOrganization ? (
            <p role="alert">This work order changed. Close this dialog and reopen the current order.</p>
          ) : isSingleUserOrg ? (
            <div className="flex items-center gap-2 rounded-lg bg-accent p-3 text-accent-foreground">
              <AlertCircle className="h-4 w-4 text-accent-foreground" />
              <p className="text-sm">
                {online
                  ? 'Accept and start this order yourself. If saved offline, choose Start Work separately.'
                  : 'This assignment will sync when you reconnect. You can choose Start Work while offline.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <label htmlFor={assigneeSelectId} className="text-sm font-medium">Assign To</label>
              <Select
                value={selectedAssignee}
                onValueChange={setSelectedAssignee}
                disabled={isSubmitting || !canSubmitAssignee}
              >
                <SelectTrigger id={assigneeSelectId} className="min-h-11">
                  <SelectValue placeholder={canSubmitAssignee ? 'Select assignee...' : 'Loading assignees...'} />
                </SelectTrigger>
                <SelectContent>
                  {assigneeOptions.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      <div className="flex items-center gap-2">
                        {option.type === 'leave_unassigned' ? (
                          <Users className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <User className="h-4 w-4" />
                        )}
                        <div>
                          <span>{option.name}</span>
                          {option.role && (
                            <span className="text-xs text-muted-foreground ml-1">
                              ({option.role})
                            </span>
                          )}
                        </div>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex gap-2 pt-4">
            <Button
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
              className="flex-1 min-h-11"
            >
              Cancel
            </Button>
            <Button
              onClick={handleAccept}
              disabled={!canAccept}
              className="flex-1 min-h-11"
            >
              {isSubmitting ? 'Accepting…' : isSingleUserOrg ? (online ? 'Accept & start' : 'Assign to me')
                : selectedAssignee === 'unassigned' ? 'Accept' : 'Accept & Assign'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default WorkOrderAcceptanceModal;
