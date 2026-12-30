import { ACTION_LABELS, type AuditAction, type AuditChanges } from '@/types/audit';

/** Older events store individual values instead of before/after pairs. */
export function normalizeAuditChanges(changes: unknown, action: AuditAction): AuditChanges {
  if (!changes || typeof changes !== 'object') return {};
  return Object.fromEntries(Object.entries(changes).map(([field, value]) => {
    if (value && typeof value === 'object' && ('old' in value || 'new' in value)) {
      return [field, { old: value.old ?? null, new: value.new ?? null }];
    }
    return [field, action === 'DELETE' ? { old: value, new: null } : { old: null, new: value }];
  }));
}

export function auditActionLabel(action: AuditAction, changes: AuditChanges, noteId?: string): string {
  if (action === 'DELETE' && Object.keys(changes).length === 1) {
    if ('image_file_name' in changes) return noteId ? 'Note image deleted' : 'Image deleted';
    if ('note_content' in changes) return 'Note deleted';
  }
  return ACTION_LABELS[action] ?? action;
}

export function auditValueText(value: unknown): string {
  if (value == null) return '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** Invitation events share the organization's entity ID. Export only these fields. */
export function auditInvitation(entry: { entity_type: string; metadata?: unknown }) {
  const details = entry.metadata;
  if (entry.entity_type !== 'organization' || !details || typeof details !== 'object' ||
      !('invitation_id' in details) || typeof details.invitation_id !== 'string') return undefined;
  return {
    id: details.invitation_id,
    role: 'role' in details && typeof details.role === 'string' ? details.role : undefined,
    status: 'status' in details && typeof details.status === 'string' ? details.status : undefined,
  };
}

/** Notes and images share their parent record's entity ID. */
export function auditNoteIds(entry: { metadata?: unknown }) {
  const details = entry.metadata;
  if (!details || typeof details !== 'object') return {};
  return {
    note_id: 'note_id' in details && typeof details.note_id === 'string' ? details.note_id : undefined,
    image_id: 'image_id' in details && typeof details.image_id === 'string' ? details.image_id : undefined,
  };
}
