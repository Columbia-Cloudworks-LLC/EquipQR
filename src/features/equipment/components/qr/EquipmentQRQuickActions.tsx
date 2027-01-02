import React, { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Camera, ClipboardCheck, Clock, Loader2, Wrench } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type {
  QRActionEquipment,
  QRActionPermissionContext,
  QRActionType,
} from '@/features/equipment/services/equipmentQRPermissions';
import type { Role } from '@/types/permissions';
import {
  canRunQRAction,
  fetchQRActionTeamMemberships,
  type QRActionTeamMembership,
} from '@/features/equipment/services/equipmentQRPermissions';
import { getAuthClaims } from '@/lib/authClaims';
import { logger } from '@/utils/logger';

type QRWorkOrderIntent = 'issue' | 'pm' | 'request';

/** The permission lookup never reached the server (not a refusal from it). */
const CONNECTION_LOST_PATTERN = /Failed to fetch|Load failed|NetworkError|ERR_INTERNET|ERR_NETWORK|net::/i;

const QRWorkOrderDialog = lazy(() => import('@/features/equipment/components/qr/QRWorkOrderDialog'));
const QRUpdateHoursDialog = lazy(() => import('@/features/equipment/components/qr/QRWorkingHoursDialog'));
const QRNoteImageDialog = lazy(() => import('@/features/equipment/components/qr/QRNoteImageDialog'));

interface EquipmentQRQuickActionsProps {
  equipment: QRActionEquipment;
  userRole: Role;
  userDisplayName: string;
  customerRole?: 'viewer' | 'requestor';
  /** Scan that this action set originated from; used to attribute follow-up events. */
  scanId?: string | null;
  onWorkingHoursUpdated?: (newHours: number) => void;
  /**
   * Team memberships already known on this device (from the saved session).
   * Used only when the live permission lookup cannot reach the server, so the
   * actions keep working with no signal. The server checks again on sync.
   */
  savedTeamMemberships?: QRActionTeamMembership[];
}

type DialogState =
  | { type: 'work-order'; intent: QRWorkOrderIntent }
  | { type: 'hours' }
  | { type: 'note' }
  | null;

type SuccessMessage =
  | { message: string; workOrderId?: string }
  | null;

const ACTION_DENIED_COPY: Record<QRActionType, string> = {
  'pm-work-order': 'You need work order access for this equipment team to create a work order from the scan page.',
  'generic-work-order': 'You need work order access for this equipment team to create a work order from the scan page.',
  'update-hours': 'Only organization admins, owners, or managers of this equipment team can update hours from the scan page.',
  'note-image': 'You need equipment note access for this equipment team to add a note or image from the scan page.',
};

export default function EquipmentQRQuickActions({
  equipment,
  userRole,
  userDisplayName,
  customerRole,
  scanId,
  onWorkingHoursUpdated,
  savedTeamMemberships,
}: EquipmentQRQuickActionsProps) {
  const [dialog, setDialog] = useState<DialogState>(null);
  const [activePermissionContext, setActivePermissionContext] = useState<QRActionPermissionContext | null>(null);
  const [permissionMessage, setPermissionMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<SuccessMessage>(null);
  const [checkingAction, setCheckingAction] = useState<QRActionType | null>(null);

  const loadTeamMemberships = async (): Promise<QRActionTeamMembership[]> => {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline && savedTeamMemberships) return savedTeamMemberships;
    try {
      return await fetchQRActionTeamMemberships(equipment.organizationId, userRole, equipment.teamId);
    } catch (error) {
      if (savedTeamMemberships && CONNECTION_LOST_PATTERN.test(error instanceof Error ? error.message : '')) {
        return savedTeamMemberships;
      }
      throw error;
    }
  };

  const openAction = async (action: QRActionType, nextDialog: DialogState) => {
    setCheckingAction(action);
    setPermissionMessage(null);
    setSuccessMessage(null);

    try {
      const claims = await getAuthClaims();
      if (!claims?.sub) {
        setPermissionMessage('User not authenticated.');
        return;
      }
      const permissionContext: QRActionPermissionContext = {
        userId: claims.sub,
        organizationId: equipment.organizationId,
        userRole,
        teamMemberships: [],
      };
      const teamMemberships = await loadTeamMemberships();
      const nextPermissionContext = { ...permissionContext, teamMemberships };

      if (!canRunQRAction(action, nextPermissionContext, equipment.teamId)) {
        setPermissionMessage(ACTION_DENIED_COPY[action]);
        return;
      }

      setActivePermissionContext(nextPermissionContext);
      setDialog(nextDialog);
    } catch (error) {
      logger.error('QR quick action permission check failed', error);
      const message = error instanceof Error ? error.message : 'Unable to check permissions for this action.';
      setPermissionMessage(message);
    } finally {
      setCheckingAction(null);
    }
  };

  if (customerRole === 'viewer') return null;
  const requesting = customerRole === 'requestor';
  const renderSpinner = (action: QRActionType) =>
    checkingAction === action ? <Loader2 className="h-4 w-4 animate-spin" /> : null;

  return (
    <section className="space-y-3" aria-labelledby="qr-quick-actions-heading">
      <h2 id="qr-quick-actions-heading" className="sr-only">
        Quick Actions
      </h2>

      {permissionMessage && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{permissionMessage}</AlertDescription>
        </Alert>
      )}

      {successMessage && (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{successMessage.message}</span>
            {successMessage.workOrderId && (
              <Button asChild variant="outline" size="sm" className="w-fit">
                <Link
                  to={`/dashboard/work-orders/${successMessage.workOrderId}`}
                  reloadDocument
                >
                  Open work order
                </Link>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          size="lg"
          variant="outline"
          className="col-span-2 gap-2 touch-manipulation"
          onClick={() => openAction('generic-work-order', { type: 'work-order', intent: requesting ? 'request' : 'issue' })}
          disabled={checkingAction !== null}
        >
          {renderSpinner('generic-work-order') ?? <Wrench className="h-5 w-5" />}
          {requesting ? 'Request service' : 'Report Issue / New WO'}
        </Button>
        {!requesting && <>
          <Button
            type="button"
            size="lg"
            variant="secondary"
            className="h-auto min-h-12 gap-1 whitespace-normal px-2 py-2 touch-manipulation"
            onClick={() => openAction('pm-work-order', { type: 'work-order', intent: 'pm' })}
            disabled={checkingAction !== null}
          >
            {renderSpinner('pm-work-order') ?? <ClipboardCheck className="h-5 w-5" />}
            Start PM
          </Button>
          <Button
            type="button"
            size="lg"
            variant="secondary"
            className="h-auto min-h-12 gap-1 whitespace-normal px-2 py-2 touch-manipulation"
            onClick={() => openAction('update-hours', { type: 'hours' })}
            disabled={checkingAction !== null}
          >
            {renderSpinner('update-hours') ?? <Clock className="h-5 w-5" />}
            Update Hours
          </Button>
          <Button
            type="button"
            variant="outline"
            className="col-span-2 min-h-[44px] gap-2 touch-manipulation"
            onClick={() => openAction('note-image', { type: 'note' })}
            disabled={checkingAction !== null}
          >
            {renderSpinner('note-image') ?? <Camera className="h-4 w-4" />}
            Add Note / Upload Image
          </Button>
        </>}
      </div>

      {dialog && (
        <Suspense fallback={null}>
          {dialog.type === 'work-order' && (
            <QRWorkOrderDialog
              open
              intent={dialog.intent}
              equipment={equipment}
              permissionContext={activePermissionContext}
              scanId={scanId}
              onOpenChange={(open) => {
                if (!open) {
                  setDialog(null);
                  setActivePermissionContext(null);
                }
              }}
              onCreated={(workOrder, title) => {
                setDialog(null);
                setActivePermissionContext(null);
                setSuccessMessage(
                  workOrder
                    ? {
                        message: requesting
                          ? `Request received for "${workOrder.title}". Open the work order to follow shop updates.`
                          : `Work order "${workOrder.title}" was created.`,
                        workOrderId: workOrder.id,
                      }
                    : {
                        message: requesting
                          ? `"${title}" saved on this device. The shop will receive it after it syncs. Reconnect to finish sending.`
                          : `Work order "${title}" saved on this device. It will sync when you are back online.`,
                      },
                );
              }}
            />
          )}
          {dialog.type === 'hours' && (
            <QRUpdateHoursDialog
              open
              equipment={equipment}
              permissionContext={activePermissionContext}
              scanId={scanId}
              onOpenChange={(open) => {
                if (!open) {
                  setDialog(null);
                  setActivePermissionContext(null);
                }
              }}
              onSuccess={(newHours, queuedOffline) => {
                setDialog(null);
                setActivePermissionContext(null);
                setSuccessMessage({
                  message: queuedOffline
                    ? `Working hours of ${newHours} saved on this device. They will sync when you are back online.`
                    : `Working hours updated to ${newHours} hours.`,
                });
                onWorkingHoursUpdated?.(newHours);
              }}
            />
          )}
          {dialog.type === 'note' && (
            <QRNoteImageDialog
              open
              onClose={() => {
                setDialog(null);
                setActivePermissionContext(null);
              }}
              equipmentId={equipment.id}
              equipmentName={equipment.name}
              organizationId={equipment.organizationId}
              equipmentTeamId={equipment.teamId}
              permissionContext={activePermissionContext}
              scanId={scanId}
              userDisplayName={userDisplayName}
              onSuccess={(message) => {
                setDialog(null);
                setActivePermissionContext(null);
                setSuccessMessage({ message });
              }}
            />
          )}
        </Suspense>
      )}
    </section>
  );
}
