import Papa from 'papaparse';
import type { Desk, Paper } from './contract';
import { draftProposal } from './proposal';
import { approvedTeams } from './matching';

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

export function sourceFromNotes(paper: Paper): Row {
  if (paper.source) return paper.source;
  // Older imports retained the original columns under these headings in notes.
  const row: Row = {};
  let field = '';
  for (const part of paper.notes.split('\n')) {
    const index = fields.findIndex((f) => part.startsWith(f + ' · '));
    if (index >= 0) {
      field = columns[index];
      row[field] = part.slice(fields[index].length + 3);
    } else if (field) row[field] += '\n' + part;
  }
  return row;
}

export function proposeFromNotes(paper: Paper) {
  if (paper.source && paper.lines.length) return;
  const source = sourceFromNotes(paper);
  if (!source.parts_and_inventory_notes && !source.labor_and_billing_notes) return;
  const proposed = draftProposal(paper, source);
  if (!proposed.lines.length) return;
  if (!paper.lines.length) return proposed;
  // A clerk may already have entered time, a supplier lot or some of the parts.
  // Keep every existing line and ID. Compare each only once, and let the clerk
  // review the additions independently of the retained prices and visit.
  const remaining = [...proposed.lines];
  const saved = paper.lines.map((line) => {
    const index = remaining.findIndex(
      (candidate) =>
        candidate.kind === line.kind &&
        candidate.usage === line.usage &&
        candidate.quantity === line.quantity &&
        ((candidate.evidence && candidate.evidence === line.evidence) ||
          candidate.description.trim().toLowerCase() === line.description.trim().toLowerCase() ||
          ['labor', 'travel', 'mileage'].includes(line.kind) ||
          (line.usage === 'outside' &&
            line.costCents != null &&
            line.costCents === candidate.costCents &&
            line.unit === candidate.unit &&
            line.markupBps === candidate.markupBps)),
    );
    if (index < 0) return line;
    const [match] = remaining.splice(index, 1);
    return {
      ...line,
      evidence: line.evidence ?? match.evidence,
      includedPieces: line.includedPieces ?? match.includedPieces,
    };
  });
  if (!remaining.length) return;
  return { ...proposed, lines: [...saved, ...remaining] };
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
  const paper: Paper = {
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
  return { ...paper, ...draftProposal(paper, row) };
}

export interface DraftRow {
  id: string;
  paper: Paper;
  duplicate: boolean;
}

export function parsePapers(
  csv: string,
  existing: string[],
  teams?: Desk['teams'],
  aliases?: Desk['settings']['aliases'],
): DraftRow[] {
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
  return parsed.data.map((row, i) => {
    const paper = readPaper(row);
    if (!paper.reference) throw new Error('Enter a paper reference on row ' + (i + 2) + '.');
    if (teams && paper.disposition === 'invoice') {
      const matches = approvedTeams(teams, paper.customer, aliases);
      if (matches.length !== 1 || !matches[0].payer) paper.holds.push('Customer or payer');
    }
    const key = paper.reference.toLowerCase();
    const duplicate = keys.has(key);
    keys.add(key);
    return { paper, duplicate, id: crypto.randomUUID() };
  });
}

export const paperHeader = columns.join(',');
