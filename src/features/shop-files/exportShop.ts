import { supabase } from '@/integrations/supabase/client';
import { arrayToCsv, downloadBlob, downloadJson, filenameWithDate } from '@/utils/exportUtils';
import { z } from 'zod';

const sections = [
  'organizations', 'customers', 'customer_sites', 'customer_contacts', 'external_customer_contacts',
  'teams', 'team_members', 'equipment', 'equipment_notes', 'equipment_status_history',
  'equipment_working_hours_history', 'work_orders', 'work_order_equipment', 'work_order_notes',
  'work_order_status_history', 'work_order_costs', 'work_order_invoice_details', 'inventory_items',
  'inventory_transactions', 'equipment_part_compatibility', 'part_identifiers',
  'part_compatibility_rules', 'part_alternate_groups', 'part_alternate_group_members',
  'preventative_maintenance', 'pm_checklist_templates', 'pm_interval_policies', 'pm_status_history',
  'pm_template_compatibility_rules', 'pm_settings', 'pm_drafts', 'estimates', 'cores', 'pricing',
  'custody', 'operator_checklist_templates', 'equipment_operator_checkin_settings',
  'operator_checkin_submissions', 'quick_forms', 'quick_form_submissions',
];

// The owner-only export_shop_page RPC projects the fields for each section.
const page = z.array(z.record(z.string(), z.json()));
type Row = z.infer<typeof page>[number];
type Cursor = Record<string, string>;

function cursorFor(section: string, row: Row): Cursor {
  const columns: Record<string, string[]> = {
    customer_contacts: ['customer_id', 'user_id'],
    equipment_part_compatibility: ['equipment_id', 'inventory_item_id'],
    custody: ['equipment_id'],
    pm_settings: ['equipment_id'],
    pricing: ['organization_id'],
    work_order_invoice_details: ['work_order_id'],
  };
  return Object.fromEntries((columns[section] ?? ['id']).map(k => [k, z.string().parse(row[k])]));
}

async function readSection(org: string, section: string, signal: AbortSignal) {
  let cursor: Cursor | undefined;
  const rows: Row[] = [];
  for (;;) {
    signal.throwIfAborted();
    const { data, error } = await supabase.rpc('export_shop_page', {
      p_org: org, p_section: section, p_after: cursor,
    }).abortSignal(signal);
    if (error) throw error;
    const batch = page.parse(data);
    rows.push(...batch);
    if (batch.length < 250) return rows;
    const next = cursorFor(section, batch[batch.length - 1]);
    if (JSON.stringify(next) === JSON.stringify(cursor)) throw new Error('Repeated export cursor');
    cursor = next;
  }
}

function toCsv(records: Row[]) {
  if (!records.length) return '';
  const headers = Object.keys(records[0]);
  return arrayToCsv(headers, records.map(r => headers.map(key => {
    const value = r[key];
    if (value == null) return '';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  })));
}

export async function exportShop(
  org: string, csv: boolean, signal: AbortSignal, progress: (message: string) => void,
) {
  const records: Record<string, Row[]> = {};
  const counts: Record<string, number> = {};
  const archive: Record<string, Uint8Array> = {};
  const zip = csv ? await import('fflate') : null;
  const remaining = [...sections];
  let done = 0;
  async function worker() {
    let name;
    while ((name = remaining.shift())) {
      const rows = await readSection(org, name, signal);
      signal.throwIfAborted();
      if (zip) archive[name + '.csv'] = zip.strToU8(toCsv(rows));
      else records[name] = rows;
      counts[name] = rows.length;
      progress('Collected ' + (++done) + ' of ' + sections.length + ' sections');
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  signal.throwIfAborted();
  const manifest = {
    version: 1 as const, organizationId: org, exportedAt: new Date().toISOString(), counts,
    excludes: ['media files', 'private notes', 'scan logs', 'account and integration credentials'],
  };
  if (zip) {
    archive['manifest.json'] = zip.strToU8(JSON.stringify(manifest, null, 2));
    const compressed = zip.zipSync(archive, { level: 1 });
    downloadBlob(new Blob([new Uint8Array(compressed)], { type: 'application/zip' }), filenameWithDate('shop', 'zip'));
  } else {
    downloadJson({ ...manifest, records }, filenameWithDate('shop', 'json'));
  }
}
