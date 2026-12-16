import { z } from 'zod';
import { arrayToCsv, downloadCsv } from '@/utils/exportUtils';
import { supabase } from '@/integrations/supabase/client';

const fields = {
  customers: ['name', 'email', 'phone', 'notes'],
  parts: ['name', 'sku', 'external_id', 'description', 'quantity_on_hand', 'low_stock_threshold', 'default_unit_cost', 'location'],
};
export type ImportKind = keyof typeof fields;
type Row = Record<string, string | number>;
export interface Review {
  rows: Row[];
  errors: string[];
  ignored: string[];
}
const aliases: Record<string, string> = {
  customer: 'name', customer_name: 'name', company: 'name', company_name: 'name',
  e_mail: 'email', email_address: 'email', phone_number: 'phone', telephone: 'phone',
  part_name: 'name', item: 'name', item_name: 'name', part_number: 'sku', part_no: 'sku',
  qty: 'quantity_on_hand', quantity: 'quantity_on_hand', stock: 'quantity_on_hand', on_hand: 'quantity_on_hand',
  reorder_point: 'low_stock_threshold', minimum: 'low_stock_threshold', unit_cost: 'default_unit_cost',
  cost: 'default_unit_cost', bin: 'location',
};

export function template(kind: ImportKind) {
  downloadCsv(arrayToCsv(fields[kind], []), kind + '-template.csv');
}

function header(raw: string) {
  const key = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
}

function validate(row: Row) {
  if (!row.name || String(row.name).length > 200) return 'Enter a name of up to 200 characters.';
  if (Object.values(row).some(v => String(v).length > 4000)) return 'A field exceeds 4,000 characters.';
  if (row.email && (!z.email().safeParse(row.email).success || String(row.email).length > 254)) {
    return 'Check the email address.';
  }
  for (const k of ['quantity_on_hand', 'low_stock_threshold']) {
    if (row[k] == null) continue;
    if (!/^\d+$/.test(String(row[k])) || Number(row[k]) > 2147483647) return 'Use whole numbers for stock and thresholds.';
    row[k] = Number(row[k]);
  }
  if (row.default_unit_cost != null) {
    const value = String(row.default_unit_cost).replace(/^\$\s*/, '');
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value)) return 'Check the unit cost.';
    row.default_unit_cost = Number(value.replaceAll(',', ''));
    if (row.default_unit_cost >= 100000000) return 'Unit cost must be under 100,000,000.';
  }
}

export async function reviewCsv(kind: ImportKind, text: string): Promise<Review> {
  const { default: Papa } = await import('papaparse');
  const result = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy', preview: 502 });
  const [columns = [], ...lines] = result.data;
  const ignored = columns.filter(c => !fields[kind].includes(header(c)));
  const invalid = (message: string) => ({ rows: [], ignored, errors: [message] });
  if (result.errors.some(e => e.code !== 'UndetectableDelimiter')) return invalid('Check the CSV quotes and separators.');
  if (!lines.length || lines.length > 500) return invalid('Choose a file with 1 to 500 data rows.');
  const keys = columns.map(header);
  const recognized = keys.filter(k => fields[kind].includes(k));
  if (!recognized.includes('name')) return invalid('Include a name column.');
  if (new Set(recognized).size !== recognized.length) return invalid('Remove duplicate columns.');
  const rows: Row[] = [];
  const errors: string[] = [];
  lines.forEach((cells, i) => {
    const row: Row = {};
    keys.forEach((key, j) => {
      const value = cells[j]?.trim();
      if (value && fields[kind].includes(key)) row[key] = value;
    });
    const problem = cells.slice(keys.length).some(c => c.trim()) ? 'Too many columns.' : validate(row);
    if (problem) errors.push('Row ' + (i + 2) + ' - ' + problem);
    else rows.push(row);
  });
  return { rows, errors, ignored };
}

export async function importRows(org: string, kind: ImportKind, rows: Row[]) {
  const { data, error } = await supabase.rpc('import_shop_rows', { p_org: org, p_kind: kind, p_rows: rows });
  if (error) throw error;
  return z.object({ inserted: z.number(), skipped: z.number() }).parse(data);
}
