/**
 * Export services for the audit explorer's multi-select bulk actions (#1166).
 * Selected entries can be downloaded as Markdown, Excel, or PDF. Heavy
 * libraries (Excel and PDF writers) are loaded on demand.
 */

import { logAuditExportNotification } from '@/services/auditExportPagination';
import { auditInvitation, auditNoteIds, auditValueText } from '@/services/auditChanges';
import { excelBlob, type Worksheet } from '@/utils/excelExport';
import { FormattedAuditEntry } from '@/types/audit';
import { downloadBlob, filenameWithDate, createLetterPdfWriter } from '@/utils/exportUtils';
import { formatIsoZulu } from '@/utils/dateFormatter';
import { formatAuditEntriesMarkdown } from './auditEntryMarkdown';

function changesSummaryText(entry: FormattedAuditEntry): string {
  return Object.entries(entry.changes)
    .map(([field, change]) => {
      const oldText = auditValueText(change.old);
      const newText = auditValueText(change.new);
      return `${field}: ${oldText} → ${newText}`;
    })
    .join('; ');
}

async function downloadSelection(entries: FormattedAuditEntry[], blob: Blob, extension: string) {
  if (!entries.length) return;
  await logAuditExportNotification(entries[0].organization_id, entries.length);
  downloadBlob(blob, filenameWithDate('audit-log-selection', extension));
}

export async function downloadAuditEntriesMarkdown(entries: FormattedAuditEntry[]): Promise<void> {
  const markdown = formatAuditEntriesMarkdown(entries);
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8;' });
  await downloadSelection(entries, blob, 'md');
}

export async function downloadAuditEntriesExcel(entries: FormattedAuditEntry[]): Promise<void> {
  const entryRows = entries.map((entry) => [
    formatIsoZulu(entry.created_at),
    entry.entityTypeLabel,
    entry.actionLabel,
    entry.entity_name ?? '',
    entry.actor_name,
    entry.actor_email ?? '',
    changesSummaryText(entry),
    entry.id,
    entry.entity_id,
  ]);
  const sheets: Worksheet[] = [{
    sheet: 'Entries',
    data: [
      ['Date', 'Entity Type', 'Action', 'Entity Name', 'Actor', 'Actor Email', 'Changes', 'Entry ID', 'Entity ID'],
      ...entryRows,
    ],
  }];

  const invitations = entries.flatMap(entry => {
    const invitation = auditInvitation(entry);
    return invitation ? [[entry.id, invitation.id, invitation.role ?? '', invitation.status ?? '']] : [];
  });
  if (invitations.length) sheets.push({
    sheet: 'Invitations',
    data: [['Entry ID', 'Invitation ID', 'Role', 'Status'], ...invitations],
  });

  const notes = entries.flatMap(entry => {
    const { note_id, image_id } = auditNoteIds(entry);
    return note_id || image_id ? [[entry.id, note_id ?? '', image_id ?? '']] : [];
  });
  if (notes.length) sheets.push({
    sheet: 'Notes',
    data: [['Entry ID', 'Note ID', 'Image ID'], ...notes],
  });

  const changeRows = entries.flatMap((entry) =>
    Object.entries(entry.changes).map(([field, change]) => [
      formatIsoZulu(entry.created_at),
      entry.entity_name ?? '',
      entry.actionLabel,
      field,
      change.old == null ? '' : auditValueText(change.old),
      change.new == null ? '' : auditValueText(change.new),
      entry.id,
    ]),
  );
  if (changeRows.length > 0) {
    sheets.push({
      sheet: 'Field Changes',
      data: [
        ['Date', 'Entity Name', 'Action', 'Field', 'Old Value', 'New Value', 'Entry ID'],
        ...changeRows,
      ],
    });
  }

  const blob = await excelBlob(sheets);
  await downloadSelection(entries, blob, 'xlsx');
}

export async function downloadAuditEntriesPdf(entries: FormattedAuditEntry[]): Promise<void> {
  const { writeLine, addGap, doc } = await createLetterPdfWriter({ unicodeFallback: true });

  writeLine('Audit Log Export', { bold: true, size: 16 });
  addGap(4);
  writeLine(
    `${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} — generated ${formatIsoZulu(new Date().toISOString())}`,
  );
  addGap(10);

  for (const entry of entries) {
    writeLine(
      `${entry.entityTypeLabel}: ${entry.entity_name ?? 'Unknown'} — ${entry.actionLabel}`,
      { bold: true, size: 12 },
    );
    writeLine(`Date: ${formatIsoZulu(entry.created_at)}`);
    writeLine(
      `Changed by: ${entry.actor_name}${entry.actor_email ? ` (${entry.actor_email})` : ''}`,
    );
    writeLine(`Entry ID: ${entry.id}   Entity ID: ${entry.entity_id}`);

    const invitation = auditInvitation(entry);
    if (invitation) {
      writeLine('Invitation ID: ' + invitation.id);
      if (invitation.role) writeLine('Role: ' + invitation.role);
      if (invitation.status) writeLine('Status: ' + invitation.status);
    }
    const { note_id, image_id } = auditNoteIds(entry);
    if (note_id) writeLine('Note ID: ' + note_id);
    if (image_id) writeLine('Image ID: ' + image_id);
    const changeEntries = Object.entries(entry.changes);
    if (changeEntries.length > 0) {
      writeLine('Changes:', { bold: true });
      for (const [field, change] of changeEntries) {
        const oldText = auditValueText(change.old);
        const newText = auditValueText(change.new);
        writeLine(`• ${field}: ${oldText} -> ${newText}`);
      }
    } else {
      writeLine('No field changes recorded.');
    }
    addGap(10);
  }

  await downloadSelection(entries, doc.output('blob'), 'pdf');
}
