import Papa from 'papaparse';
import type { Desk, Paper } from './contract';

type Row = Record<string, string>;
const columns = [
  'ticket_ref',
  'service_date',
  'tech_author',
  'customer_as_written',
  'equipment_as_written',
  'serial_or_unit_id',
  'hour_meter',
  'work_type',
  'raw_tech_notes',
  'parts_and_inventory_notes',
  'labor_and_billing_notes',
  'invoice_status_note',
];
const fields = [
  'Paper',
  'Service date',
  'Author',
  'Customer',
  'Equipment',
  'Identifier',
  'Meter',
  'Reported work',
  'Service notes',
  'Materials',
  'Time and billing',
  'Billing note',
];
const formatDay = (y: number, m: number, d: number) => {
  const day = new Date(Date.UTC(y, m - 1, d));
  if (day.getUTCMonth() + 1 !== m || day.getUTCDate() !== d || day.getUTCFullYear() !== y) return '';
  return day.toISOString().slice(0, 10);
};
function serviceDay(raw: string) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (iso) return formatDay(+iso[1], +iso[2], +iso[3]);
  const us = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/.exec(raw);
  if (!us) return '';
  return formatDay(us[3].length === 2 ? 2000 + Number(us[3]) : Number(us[3]), +us[1], +us[2]);
}

function readPaper(row: Row): Paper {
  const value = (key: string) => row[key]?.trim() ?? '';
  const status = value('invoice_status_note');
  const serviceDate = serviceDay(value('service_date'));
  const meter = value('hour_meter');
  const serial = value('serial_or_unit_id');
  const noCharge = /do not bill|no charge|warranty|internal rework|\$0(?:\D|$)/i.test(status);
  const holds: string[] = [];
  if (/\bpo\b|purchase order/i.test(status)) holds.push('Missing PO');
  if (/\btax\b|exempt/i.test(status)) holds.push('Tax exemption');
  if (/signed|signature|attach/i.test(status)) holds.push('Signed document');
  if (!holds.length && (noCharge || /hold|wait|pending|already billed|paid/i.test(status)))
    holds.push(noCharge ? 'Confirm internal work' : 'Other');
  if (!serviceDate) holds.push('Service date');
  if (/\b(?:qty|quantity) reduced|already (?:issued|deducted|taken)/i.test(value('parts_and_inventory_notes'))) {
    holds.push('Parts or stock');
  }
  if (/core credit/i.test(status)) holds.push('Price or approval');
  return {
    reference: value('ticket_ref'),
    customer: value('customer_as_written'),
    author: value('tech_author'),
    equipment: value('equipment_as_written'),
    serial: /\b(?:PIN|SN|S\/N)\s*:\s*([^\s,;]+)/i.exec(serial)?.[1] ?? serial,
    serviceDate,
    meter: /^\d+(?:\.\d+)?$/.test(meter) ? Number(meter) : undefined,
    notes: columns
      .map((name, i) => (row[name] ? fields[i] + ' · ' + row[name] : ''))
      .filter(Boolean)
      .join('\n'),
    disposition: noCharge ? 'internal' : 'invoice',
    holds,
    lines: [],
  };
}

export interface DraftRow {
  id: string;
  paper: Paper;
  duplicate: boolean;
}

export function parsePapers(csv: string, existing: string[], teams?: Desk['teams']): DraftRow[] {
  if (csv.length > 2_000_000) throw new Error('Choose a CSV smaller than 2 MB.');
  const parsed = Papa.parse<Row>(csv, {
    header: true,
    skipEmptyLines: 'greedy',
    delimiter: ',',
    transformHeader: (name) => name.trim().toLowerCase(),
  });
  if (parsed.errors.length)
    throw new Error('Check the quotes and column count near row ' + ((parsed.errors[0].row ?? 0) + 2) + '.');
  const headers = parsed.meta.fields ?? [];
  if (!headers.includes('ticket_ref') || !headers.some((h) => h !== 'ticket_ref' && columns.includes(h))) {
    throw new Error('Include ticket_ref and at least one supported paperwork column.');
  }
  const unsupported = headers.filter((h) => !columns.includes(h));
  if (unsupported.length) throw new Error('Unrecognized columns — ' + unsupported.join(', '));
  if (!parsed.data.length || parsed.data.length > 100) throw new Error('Choose between 1 and 100 paper records.');
  const keys = new Set(existing.map((ref) => ref.trim().toLowerCase()));
  const normalize = (s?: string) => s?.trim().toLowerCase();
  return parsed.data.map((row, i) => {
    const paper = readPaper(row);
    if (!paper.reference) throw new Error('Enter a paper reference on row ' + (i + 2) + '.');
    if (teams && paper.disposition === 'invoice') {
      const written = normalize(paper.customer);
      const matches = teams.filter(
        (t) => t.payer && written && [t.payer, t.name, t.customerName].some((name) => normalize(name) === written),
      );
      if (matches.length !== 1) paper.holds.push('Customer or payer');
    }
    const key = paper.reference.toLowerCase();
    const duplicate = keys.has(key);
    keys.add(key);
    return { paper, duplicate, id: crypto.randomUUID() };
  });
}

export const paperHeader = columns.join(',');
