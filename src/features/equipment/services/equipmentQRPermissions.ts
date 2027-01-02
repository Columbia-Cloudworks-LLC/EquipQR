import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import type { Role, TeamRole } from '@/types/permissions';
import { getAuthClaims, requireAuthUserIdFromClaims } from '@/lib/authClaims';
import {
  batchResolveEquipmentDisplayImageUrls,
  extractEquipmentDisplayImagePath,
} from '@/services/imageUploadService';
import { logger } from '@/utils/logger';

type EquipmentStatus = Database['public']['Enums']['equipment_status'];

interface OrganizationRelation {
  id: string;
  name: string;
  scan_location_collection_enabled: boolean;
}

interface TeamRelation {
  id: string;
  name: string;
}

interface QRTeamRow extends TeamRelation {
  team_members?: { role: TeamRole }[];
}

interface EquipmentQRRow {
  id: string;
  organization_id: string;
  name: string;
  manufacturer: string;
  model: string;
  serial_number: string;
  status: EquipmentStatus;
  location: string | null;
  working_hours: number | null;
  image_url: string | null;
  default_pm_template_id: string | null;
  team: QRTeamRow | QRTeamRow[] | null;
  organizations: OrganizationRelation | OrganizationRelation[];
}

interface OrganizationMembershipRow {
  organization_id: string;
  role: string;
}

export interface EquipmentQRPayload {
  equipment: {
    id: string;
    name: string;
    manufacturer: string;
    model: string;
    serialNumber: string;
    status: EquipmentStatus;
    location: string | null;
    workingHours: number | null;
    /** Raw `image_url` from equipment; resolve to a display URL via `resolveEquipmentQRDisplayImageUrl`. */
    imageReference: string | null;
    defaultPmTemplateId: string | null;
    team: TeamRelation | null;
  };
  organization: OrganizationRelation;
  teamRole?: TeamRole;
  userRole: string;
}

function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export interface ResolveEquipmentQRDisplayImageContext {
  equipmentId: string;
  organizationId: string;
  stored: string | null;
}

function safeString(value: unknown): string {
  try {
    return String(value);
  } catch {
    return '[unstringifiable]';
  }
}

function summarizeResolutionError(error: unknown): { errorName: string; errorMessage: string } {
  if (error instanceof Error) {
    return {
      errorName: error.name,
      errorMessage: error.message,
    };
  }

  if (error && typeof error === 'object') {
    const errorRecord = error as { constructor?: unknown; message?: unknown; name?: unknown };
    const constructorName =
      typeof errorRecord.constructor === 'function' && typeof errorRecord.constructor.name === 'string'
        ? errorRecord.constructor.name
        : undefined;
    const objectName = typeof errorRecord.name === 'string' && errorRecord.name ? errorRecord.name : undefined;

    return {
      errorName: constructorName || objectName || 'object',
      errorMessage: 'message' in error ? safeString(errorRecord.message) : safeString(error),
    };
  }

  return {
    errorName: typeof error,
    errorMessage: safeString(error),
  };
}

/**
 * Turn canonical private-bucket paths / legacy URLs into browser-ready signed or absolute URLs.
 * Call after the QR landing shell renders so signing is not on the critical path for payload fetch.
 */
export async function resolveEquipmentQRDisplayImageUrl(
  context: ResolveEquipmentQRDisplayImageContext
): Promise<string | null> {
  const { equipmentId, organizationId, stored } = context;
  if (!stored?.trim()) return null;

  try {
    const [resolved] = await batchResolveEquipmentDisplayImageUrls([stored], {
      equipmentIds: [equipmentId],
    });

    if (resolved == null) {
      const imagePath = extractEquipmentDisplayImagePath(stored);
      if (imagePath) {
        logger.error('QR equipment image resolution failed', {
          equipmentId,
          organizationId,
          imagePath,
        });
      }
    }

    return resolved ?? null;
  } catch (error) {
    const imagePath = extractEquipmentDisplayImagePath(stored);
    logger.error('QR equipment image resolution failed', {
      equipmentId,
      organizationId,
      ...(imagePath ? { imagePath } : {}),
      ...summarizeResolutionError(error),
    });
    return null;
  }
}

const EQUIPMENT_QR_SELECT = `
  id,
  organization_id,
  name,
  manufacturer,
  model,
  serial_number,
  status,
  location,
  working_hours,
  image_url,
  default_pm_template_id,
  team:team_id(id, name, team_members(role)),
  organizations!inner(id, name, scan_location_collection_enabled)
`;

/**
 * Fetch the equipment payload for a QR scan landing page.
 *
 * The caller's identity is always derived from the authenticated JWT claims —
 * the `userId` parameter has been intentionally removed to prevent a caller
 * from supplying a different user's ID (RLS on `organization_members` allows
 * any org-member to read other members' rows, so a spoofed ID could yield a
 * `userRole` that does not belong to the current user).
 *
 * When `organizationId` is provided (preferred — QR URLs generated with
 * `equipmentQRPath(id, orgId)` include it as a query param) the lookup is
 * single-org scoped, matching EquipQR's tenant-isolation requirement.
 * When omitted (legacy QR links without `?org=`) a multi-org fallback queries
 * all organizations the authenticated user belongs to.
 */
function buildEquipmentQRPayloadFromRow(
  row: EquipmentQRRow,
  userRole: string,
): EquipmentQRPayload {
  const organization = firstRelation(row.organizations);
  if (!organization) throw new Error('Equipment organization not found');
  const team = firstRelation(row.team);

  return {
    equipment: {
      id: row.id,
      name: row.name,
      manufacturer: row.manufacturer,
      model: row.model,
      serialNumber: row.serial_number,
      status: row.status,
      location: row.location,
      workingHours: row.working_hours,
      imageReference: row.image_url,
      defaultPmTemplateId: row.default_pm_template_id,
      team: team && { id: team.id, name: team.name },
    },
    organization,
    teamRole: team?.team_members?.[0]?.role,
    userRole,
  };
}

export async function fetchEquipmentQRPayload(
  equipmentId: string,
  organizationId?: string
): Promise<EquipmentQRPayload> {
  const userId = await requireAuthUserIdFromClaims();

  if (organizationId) {
    // Preferred path: single-org scoped lookup.
    const { data: membership, error: membershipError } = await supabase
      .from('organization_members')
      .select('role')
      .eq('user_id', userId)
      .eq('organization_id', organizationId)
      .eq('status', 'active')
      .maybeSingle();

    if (membershipError) throw new Error(membershipError.message);
    if (!membership) throw new Error('You do not have access to this equipment');

    const { data, error } = await supabase
      .from('equipment')
      .select(EQUIPMENT_QR_SELECT)
      .eq('team.team_members.user_id', userId)
      .eq('organization_id', organizationId)
      .eq('id', equipmentId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) throw new Error('Equipment not found');

    const row: EquipmentQRRow = data;
    return buildEquipmentQRPayloadFromRow(row, membership.role);
  }

  // Legacy fallback for QR links that predate the `?org=` parameter.
  const { data: memberships, error: membershipError } = await supabase
    .from('organization_members')
    .select('organization_id, role')
    .eq('user_id', userId)
    .eq('status', 'active');

  if (membershipError) throw new Error(membershipError.message);
  if (!memberships || memberships.length === 0) {
    throw new Error('You do not have access to this equipment');
  }

  const membershipByOrganizationId = new Map(
    (memberships as OrganizationMembershipRow[]).map((membership) => [membership.organization_id, membership.role])
  );
  const scopedOrganizationIds = [...membershipByOrganizationId.keys()];

  const { data, error } = await supabase
    .from('equipment')
    .select(EQUIPMENT_QR_SELECT)
    .eq('team.team_members.user_id', userId)
    .in('organization_id', scopedOrganizationIds)
    .eq('id', equipmentId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) throw new Error('Equipment not found');

  const row: EquipmentQRRow = data;
  const scopedRole = membershipByOrganizationId.get(row.organization_id);
  if (!scopedRole) throw new Error('You do not have access to this equipment');

  return buildEquipmentQRPayloadFromRow(row, scopedRole);
}

export async function userLimitsSensitivePi(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('profiles')
    .select('limit_sensitive_pi')
    .eq('id', userId)
    .maybeSingle();

  // Fail closed: if the query errors or the profile row is absent, treat the
  // user as limiting sensitive PI so the QR scan flow does not attempt
  // geolocation logging when the privacy preference is unknown.
  if (error || data === null || data === undefined) return true;
  return data.limit_sensitive_pi !== false;
}

export async function insertScan(
  equipmentId: string,
  location: string | null,
  notes: string
): Promise<string> {
  const scannedBy = await requireAuthUserIdFromClaims();
  const { data, error } = await supabase
    .from('scans')
    .insert({
      equipment_id: equipmentId,
      scanned_by: scannedBy,
      location,
      notes,
    })
    .select('id')
    .single();

  if (error) throw new Error(error.message);
  return data.id;
}

const UNIQUE_VIOLATION = '23505';

/**
 * Record a scan that was made with no connection, once the device is back
 * online. The row keeps the time the scan happened on the device, and its
 * note says it was recorded offline so the timestamp can be read for what it
 * is. The id comes from the device: if the first attempt reached the server
 * but the reply was lost, the retry hits the primary key instead of adding a
 * second scan.
 */
export async function insertOfflineScan(scan: {
  scanId: string;
  equipmentId: string;
  scannedAt: string;
  location?: string | null;
}): Promise<void> {
  const scannedBy = await requireAuthUserIdFromClaims();
  const { error } = await supabase.from('scans').insert({
    id: scan.scanId,
    equipment_id: scan.equipmentId,
    scanned_by: scannedBy,
    scanned_at: scan.scannedAt,
    location: scan.location ?? null,
    notes: `QR code scan (recorded offline, synced ${new Date().toISOString()})`,
  });

  if (error && error.code !== UNIQUE_VIOLATION) throw new Error(error.message);
}

export type QRActionType = 'pm-work-order' | 'generic-work-order' | 'update-hours' | 'note-image';

export interface QRActionTeamMembership {
  teamId: string;
  role: TeamRole;
}

export interface QRActionPermissionContext {
  userId: string;
  organizationId: string;
  userRole: Role;
  teamMemberships: QRActionTeamMembership[];
}

export interface QRActionEquipment {
  id: string;
  name: string;
  organizationId: string;
  teamId: string | null;
  workingHours: number | null;
  defaultPmTemplateId: string | null;
}

function isOrgAdmin(userRole: Role): boolean {
  return userRole === 'owner' || userRole === 'admin';
}

/** Active org members may use QR quick actions; org viewers are excluded. */
function isActiveOrgMember(userRole: Role): boolean {
  return isOrgAdmin(userRole) || userRole === 'member';
}

function getMembershipForTeam(
  teamMemberships: QRActionTeamMembership[],
  teamId: string | null | undefined
): QRActionTeamMembership | null {
  if (!teamId) return null;
  return teamMemberships.find(membership => membership.teamId === teamId) ?? null;
}

const TEAM_ROLES: readonly TeamRole[] = ['owner', 'manager', 'technician', 'requestor', 'viewer'];

/** The membership RPC types `role` as a plain string; narrow it to the team_member_role enum. */
function isTeamRole(value: string): value is TeamRole {
  return TEAM_ROLES.some(role => role === value);
}

/** Team roles that may create work orders from the QR scan flow (excludes read-only viewer). */
const QR_WORK_ORDER_TEAM_ROLES: readonly TeamRole[] = ['owner', 'manager', 'technician', 'requestor'];

/** Team roles that may add notes or images from the QR scan flow (field documentation). */
const QR_NOTE_IMAGE_TEAM_ROLES: readonly TeamRole[] = ['owner', 'manager', 'technician'];

function teamRoleCanCreateQrWorkOrder(role: TeamRole | undefined): boolean {
  return role !== undefined && QR_WORK_ORDER_TEAM_ROLES.includes(role);
}

function teamRoleCanAddQrNoteImage(role: TeamRole | undefined): boolean {
  return role !== undefined && QR_NOTE_IMAGE_TEAM_ROLES.includes(role);
}

export function canRunQRAction(
  action: QRActionType,
  context: QRActionPermissionContext,
  equipmentTeamId: string | null | undefined
): boolean {
  if (!isActiveOrgMember(context.userRole)) return false;
  if (isOrgAdmin(context.userRole)) return true;

  // update-hours requires team owner/manager regardless of team assignment;
  // unteamed equipment has no team role, so plain org members are denied.
  if (action === 'update-hours') {
    const teamMembership = getMembershipForTeam(context.teamMemberships, equipmentTeamId);
    return teamMembership?.role === 'owner' || teamMembership?.role === 'manager';
  }

  if (!equipmentTeamId) return true;

  const teamMembership = getMembershipForTeam(context.teamMemberships, equipmentTeamId);

  if (!teamMembership) return false;

  if (action === 'pm-work-order' || action === 'generic-work-order') {
    return teamRoleCanCreateQrWorkOrder(teamMembership.role);
  }

  if (action === 'note-image') {
    return teamRoleCanAddQrNoteImage(teamMembership.role);
  }

  return false;
}

export async function fetchQRActionTeamMemberships(
  organizationId: string,
  userRole: Role,
  equipmentTeamId: string | null | undefined
): Promise<QRActionTeamMembership[]> {
  if (!equipmentTeamId || isOrgAdmin(userRole)) {
    return [];
  }

  const claims = await getAuthClaims();
  if (!claims?.sub) {
    throw new Error('User not authenticated');
  }

  const { data, error } = await supabase.rpc('get_user_team_memberships', {
    user_uuid: claims.sub,
    org_id: organizationId,
  });

  if (error) throw new Error(error.message);

  return (data ?? []).flatMap(membership =>
    isTeamRole(membership.role) ? [{ teamId: membership.team_id, role: membership.role }] : [],
  );
}
