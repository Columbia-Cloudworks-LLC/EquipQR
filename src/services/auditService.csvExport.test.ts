import { describe, it, expect, vi } from 'vitest';
import { auditValueText, normalizeAuditChanges } from '@/services/auditChanges';
import { applyAuditFilters } from '@/services/auditFilters';
import {
  auditJson,
  convertToCsvRows,
  generateCsvString,
} from '@/services/auditService';
import type { AuditLogEntry } from '@/types/audit';

/** Fixed UTC instant used for regression coverage (#772). */
const ZULU_INSTANT = '2024-06-15T14:30:45.123Z';

function makeEntry(created_at: string): AuditLogEntry {
  return {
    id: 'entry-1',
    organization_id: 'org-1',
    entity_type: 'equipment',
    entity_id: 'eq-1',
    entity_name: 'Forklift A',
    action: 'UPDATE',
    actor_id: 'user-1',
    actor_name: 'Pat Example',
    actor_email: 'pat@example.com',
    changes: { status: { old: 'active', new: 'inactive' } },
    metadata: {},
    created_at,
  };
}

it('preserves scalar and nested audit payloads without describing a parent deletion', () => {
  const changes = normalizeAuditChanges({ note_content: 'Oil changed' }, 'DELETE');
  const [row] = convertToCsvRows([{ ...makeEntry(ZULU_INSTANT), action: 'DELETE', changes }]);
  expect(row.action).toBe('Note deleted');
  expect(row.changesDescription).toContain('Oil changed');
  const update = normalizeAuditChanges({ action: 'CREATE', invoice: null, events: { old: null, new: { event_count: 3 } } }, 'UPDATE');
  expect(update.action.new).toBe('CREATE');
  expect(update.invoice.new).toBeNull();
  expect(auditValueText(update.events.new)).toBe('{"event_count":3}');
  expect(convertToCsvRows([{ ...makeEntry(ZULU_INSTANT), changes: update }])[0].changesDescription).toContain('{"event_count":3}');
});

it('keeps punctuation and literal percentage signs inside the search value', () => {
  const query = { or: vi.fn() };
  applyAuditFilters(query, { search: 'Lift (West), #_2 10%' });
  const value = JSON.stringify('%Lift (West), #\\_2 10\\%%');
  expect(query.or).toHaveBeenCalledWith('entity_name.ilike.' + value + ',actor_name.ilike.' + value);
});

it('keeps a record-specific audit link scoped in count and export queries', () => {
  const query = { eq: vi.fn().mockReturnThis() };
  applyAuditFilters(query, { entityType: 'equipment', entityId: 'eq-1' });
  expect(query.eq).toHaveBeenCalledWith('entity_type', 'equipment');
  expect(query.eq).toHaveBeenCalledWith('entity_id', 'eq-1');
});

describe('audit CSV export timestamps (#772)', () => {
  it('maps created_at to ISO-8601 Zulu independent of source offset notation', () => {
    const equivalentOffset = '2024-06-15T10:30:45.123-04:00';
    const rowsZ = convertToCsvRows([makeEntry(ZULU_INSTANT)]);
    const rowsOffset = convertToCsvRows([makeEntry(equivalentOffset)]);

    expect(rowsZ[0].date).toBe(ZULU_INSTANT);
    expect(rowsOffset[0].date).toBe(ZULU_INSTANT);
    expect(rowsZ[0].time).toBe('');
  });

  it('includes the Zulu timestamp in generated CSV (first column)', () => {
    const csv = generateCsvString(convertToCsvRows([makeEntry(ZULU_INSTANT)]));
    const lines = csv.split('\n');
    expect(lines[0]).toMatch(/^"Timestamp \(UTC\)",/);
    expect(lines[1]).toContain(ZULU_INSTANT);
  });
});

it('distinguishes a standalone photograph from a note attachment', () => {
  const entry = { ...makeEntry(ZULU_INSTANT), entity_type: 'work_order', action: 'DELETE',
    changes: { image_file_name: 'photo.jpg' } };
  const rows = convertToCsvRows([entry, { ...entry, metadata: { note_id: 'note-1' } }]);
  expect(rows.map(row => row.action)).toEqual(['Image deleted', 'Note image deleted']);
});

it('keeps the IDs of deleted images and notes in JSON and CSV', () => {
  const entry = { ...makeEntry(ZULU_INSTANT), entity_type: 'work_order', action: 'DELETE',
    metadata: { note_id: 'note-1', image_id: 'image-2', internal: 'private' } };
  const json = auditJson([entry]);
  expect(JSON.parse(json)[0]).toMatchObject({ note_id: 'note-1', image_id: 'image-2' });
  const csv = generateCsvString(convertToCsvRows([entry]));
  expect(csv).toContain('"note-1","image-2"');
  expect(csv + json).not.toContain('private');
});

it('distinguishes invitation events without exporting arbitrary metadata', () => {
  const entry = {
    ...makeEntry(ZULU_INSTANT), entity_type: 'organization', entity_name: 'Invitation created',
    metadata: { invitation_id: 'inv-1', role: 'member', status: 'pending', internal: 'private' },
  };
  const json = auditJson([entry]);
  expect(JSON.parse(json)[0].invitation).toEqual({ id: 'inv-1', role: 'member', status: 'pending' });
  const csv = generateCsvString(convertToCsvRows([entry]));
  expect(csv).toContain('"inv-1","member","pending"');
  expect(json + csv).not.toContain('private');
});

it('omits unapproved audit metadata and writes user labels as spreadsheet text', () => {
  const row = { ...makeEntry(ZULU_INSTANT), actor_name: '@Pat', entity_name: ' +Unit',
    metadata: { internal: 'private' }, future_column: 'private' };
  const exported = JSON.parse(auditJson([row]))[0];
  expect(exported.actor_name).toBe('@Pat');
  expect(exported).not.toHaveProperty('metadata');
  expect(exported).not.toHaveProperty('future_column');
  const csv = generateCsvString(convertToCsvRows([row]));
  expect(csv).toContain("'@Pat");
  expect(csv).toContain("' +Unit");
});
