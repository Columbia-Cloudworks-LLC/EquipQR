import { z } from 'zod';
import { creationKinds, subjectSchema, type Context, type Summary } from './model';

const target = z.object({ subject: subjectSchema, subjectId: z.string() });
export const catalogSchema = z.object({
  records: z.array(target.extend({ name: z.string(), serial: z.string().nullable(), lender: z.string().nullable() })),
  hashes: z.array(z.string()),
});
export const driveItem = z.object({
  name: z.string(), path: z.string(), parent: z.string(), mime: z.string(), hash: z.string(),
  size: z.number(), id: z.string(),
});
export const inboxSchema = z.object({
  folder: z.string().optional(), name: z.string().optional(), automatic: z.boolean().optional(),
  recursive: z.boolean().optional(), checked: z.string().nullable().optional(), failed: z.boolean().optional(),
  scanning: z.boolean().optional(), rules: z.record(z.string(), target).default({}), items: z.array(driveItem).default([]),
});
export type DriveItem = z.infer<typeof driveItem>;
export type Catalog = z.infer<typeof catalogSchema>;
export type Candidate = Catalog['records'][number];
export type Inbox = z.infer<typeof inboxSchema>;
export type Dates = { validFrom?: string; expiresOn?: string; reviewOn?: string; terms?: string };
export type Selection = { file?: File; driveId?: string; item?: DriveItem; name: string; hash?: string; text?: string; suggestedKind?: string };
export type Filing = { target?: Context; kind: string; title: string; renewal?: Summary; dates: Dates };

export function driveId(link: string, folder = false) {
  try {
    const url = new URL(link);
    if (url.origin !== 'https://drive.google.com' || url.username || url.password) return;
    const match = folder ? /\/folders\/([\w-]+)(?:\/|$)/.exec(url.pathname)
      : /^\/file\/d\/([\w-]+)(?:\/|$)/.exec(url.pathname);
    const id = match?.[1] ?? (!folder && url.pathname === '/open' ? url.searchParams.get('id') : undefined);
    return id && /^[\w-]{10,200}$/.test(id) ? id : undefined;
  } catch { return; }
}
export const driveUrl = (id: string) => 'https://drive.google.com/file/d/' + encodeURIComponent(id) + '/view';
const clean = (t: string) => ' ' + t.toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim() + ' ';
const contains = (haystack: string, term?: string | null) =>
  !!term && clean(term).trim().length >= 3 && haystack.includes(clean(term));
const kinds: [RegExp, string][] = [
  [/\b(payoff|pay off)\b/, 'payoff'], [/\b(lien release|release of lien|lender release)\b/, 'lien_release'],
  [/\b(lien search|ucc search)\b/, 'lien'], [/\b(rental consent|permission to rent)\b/, 'rental_consent'],
  [/\b(financing statement|ucc 1|title filing)\b/, 'financing_statement'],
  [/\b(payment confirmation|proof of payment)\b/, 'payment_confirmation'],
  [/\b(loan|financing|finance|security) agreement\b/, 'finance_agreement'],
  [/\b(bill of sale|title|certificate of origin)\b/, 'ownership'], [/\b(serial|pin) plate\b/, 'serial_plate'],
  [/\b(sale|sales) agreement\b/, 'sale_bill'], [/\b(bill of lading|bol|dispatch ticket)\b/, 'lading'],
  [/\b(proof of delivery|pod|delivery receipt)\b/, 'delivery_receipt'], [/\b(haul|transport) permit\b/, 'haul_permit'],
  [/\bcarrier insurance\b/, 'carrier_cover'], [/\b(gate pass|loadout pass)\b/, 'gate_pass'],
  [/\bfreight invoice\b/, 'freight_invoice'], [/\b(transport exception|damage report)\b/, 'transport_exception'],
  [/\b(loaded|load) photo\b/, 'load_photo'], [/\b(delivery|arrival) photo\b/, 'delivery_photo'],
  [/\b(physical damage|equipment coverage|inland marine|property insurance)\b/, 'property'],
  [/\b(coi|liability|insurance|insurance certificate)\b/, 'liability'],
  [/\bresale certificate\b/, 'resale'], [/\b(agricultural|agriculture) certificate\b/, 'agriculture'],
  [/\btimber certificate\b/, 'timber'], [/\bexemption certificate\b/, 'exemption'],
  [/\b(warranty|recall)\b/, 'warranty'], [/\brepair (authorization|approval)\b/, 'repair_approval'],
  [/\b(purchase order|po)\b/, 'purchase_order'], [/\brental agreement\b/, 'rental'],
  [/\bdamage waiver\b/, 'waiver'], [/\breturn inspection\b/, 'return_receipt'],
  [/\b(inspection|safety record)\b/, 'inspection'], [/\btraining\b/, 'training'],
];

function day(raw?: string) {
  if (!raw) return;
  const [a,b,c] = raw.split(/[-/.]/);
  const [year,month,date] = a.length === 4 ? [a,b,c] : [c,a,b];
  const value = year + '-' + month.padStart(2,'0') + '-' + date.padStart(2,'0');
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+parsed) && parsed.toISOString().startsWith(value) ? value : undefined;
}
export function extractDates(text: string): Dates {
  const labeled = (pattern: RegExp) => {
    const matches = [...text.matchAll(pattern)].map(m => day(m[1])).filter(Boolean);
    return new Set(matches).size === 1 ? matches[0] : undefined;
  };
  const validFrom = labeled(/\b(?:effective|starts?|valid from|policy eff)(?: date)?[\s:.-]+(\d{1,4}[./-]\d{1,2}[./-]\d{2,4})\b/gi);
  const expiresOn = labeled(/\b(?:expires?(?: on)?|expiration|valid (?:through|until)|policy exp)(?: date)?[\s:.-]+(\d{1,4}[./-]\d{1,2}[./-]\d{2,4})\b/gi);
  return { ...(validFrom && { validFrom }), ...(expiresOn && { expiresOn }) };
}
export function sameRecord(a?: Context, b?: Context) {
  return !!a && !!b && a.subject === b.subject && a.subjectId === b.subjectId;
}
export const recordKey = (c: Context) => c.subject + '/' + c.subjectId;
export const formatRecord = (r: Candidate) => r.name + (r.serial && !r.name.includes(r.serial) ? ' · ' + r.serial : '');

// Match private_evidence.drive_title, including the database's character limit.
export function titleFromFilename(name: string) {
  const stem = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  return Array.from(stem).slice(0, 120).join('').trimEnd();
}

export function suggest(input: Selection, catalog: Catalog, docs: Summary[], rules: Inbox['rules'] = {}): Filing {
  const title = titleFromFilename(input.name);
  const content = input.text ?? '';
  const filename = clean(title);
  const metadata = input.item?.path ? clean([title, input.item.path].join(' ')) : filename;
  const text = content ? clean([title, input.item?.path, content].join(' ')) : metadata;
  const dates = extractDates(content);
  const sources = docs.filter(d => input.driveId && d.driveId === input.driveId && !d.archived && d.subject !== 'paper');
  if (sources.length === 1) {
    const renewal = sources[0];
    return { renewal, kind: renewal.kind, title, dates, target: renewal };
  }
  const kind = (kinds.find(([pattern]) => pattern.test(filename)) ??
    kinds.find(([pattern]) => pattern.test(text)))?.[1] ?? input.suggestedKind ?? '';
  const finance = ['payoff','lien_release','finance_agreement','payment_confirmation','financing_statement'].includes(kind);
  const permitted = new Set(subjectSchema.options.filter(subject => creationKinds(subject).some(([key]) => key === kind)));
  const candidates = catalog.records.filter(r => permitted.has(r.subject));
  const rule = input.item && rules[input.item.parent];
  function bestMatch(value: string, folderRule?: Context) {
    const scored = candidates.map(r => {
      const serial = contains(value,r.serial);
      const name = contains(value,r.name);
      const lender = contains(value,r.lender);
      const specific = contains(value,r.subjectId.slice(-8));
      let score = specific ? 15 : serial ? 8 : name ? 5 : 0;
      if (finance && r.subject === 'finance' && (serial || lender || name)) score += lender ? 12 : 3;
      if (sameRecord(folderRule,r)) score += 7;
      if (score && r.subject === 'equipment' && !finance) score += 1;
      if (score && r.subject === 'customer' && ['liability','property'].includes(kind)) score += 4;
      return { r, score };
    }).filter(row => row.score).sort((a,b) => b.score - a.score);
    return scored.length && scored[0].score !== scored[1]?.score ? scored[0].r : undefined;
  }

  let target = bestMatch(metadata,rule);
  if (content) {
    // Only keep a match the filename resolves on its own. A folder default can hide a tie.
    const byName = rule || input.item?.path ? bestMatch(filename) : target;
    if (!sameRecord(target,byName)) target = bestMatch(text,rule);
  }
  const related = docs.filter(d => !d.archived && sameRecord(d,target) && d.kind === kind);
  const renewal = related.length === 1 && (!related[0].version || ['liability','property','resale','exemption','carrier_cover'].includes(kind))
    ? related[0] : undefined;
  return { title, dates, kind, target, renewal };
}

export function categorize(inputs: Selection[], known: string[]) {
  const hashes = new Set(known);
  const ids = new Set<string>();
  return inputs.map(item => {
    const duplicate = !!((item.hash && hashes.has(item.hash)) || (item.driveId && ids.has(item.driveId)));
    if (item.hash) hashes.add(item.hash);
    if (item.driveId) ids.add(item.driveId);
    return duplicate;
  });
}
