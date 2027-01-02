import { z } from 'zod';

export const transportKinds = {
  gate_pass: 'Gate release or loadout pass',
  lading: 'Bill of lading or dispatch ticket',
  carrier_cover: 'Carrier insurance',
  haul_permit: 'Transport permit',
  load_photo: 'Loaded equipment photo',
  delivery_photo: 'Arrival condition photo',
  delivery_receipt: 'Signed proof of delivery',
  freight_invoice: 'Freight invoice',
  transport_exception: 'Transport exception report',
};

const financingOnly = {
  finance_agreement: 'Financing agreement',
  financing_statement: 'Financing statement or title filing',
  payment_confirmation: 'Lender payment confirmation',
};
export const documentKinds = {
  ...financingOnly,
  ownership: 'Title, origin or bill of sale',
  serial_plate: 'Serial or PIN plate photo',
  lien_release: 'Written lender release',
  sale_bill: 'Signed sale agreement',
  lien: 'Lien search or release',
  payoff: 'Payoff letter',
  liability: 'Liability insurance',
  property: 'Equipment damage coverage',
  resale: 'Resale certificate',
  exemption: 'Exemption certificate',
  agriculture: 'Agricultural certificate',
  timber: 'Timber certificate',
  warranty: 'Warranty or recall',
  repair_approval: 'Repair authorization',
  purchase_order: 'Purchase order',
  rental: 'Rental agreement',
  waiver: 'Signed damage waiver',
  rental_consent: 'Lender rental permission',
  rental_photo: 'Rental inspection photo',
  return_receipt: 'Signed return inspection',
  ...transportKinds,
  inspection: 'Inspection or safety record',
  training: 'Training record',
  other: 'Other document',
};
export function creationKinds(subject?: Subject) {
  return Object.entries(documentKinds).filter(([key]) => {
    if (subject === 'finance') return key in financingOnly || ['lien', 'payoff', 'lien_release', 'rental_consent', 'other'].includes(key);
    if (subject === 'transport') return key in transportKinds || key === 'other';
    return key !== 'rental_photo' && !(key in transportKinds) && !(key in financingOnly);
  });
}
export const subjects = {
  finance: 'Financing',
  transport: 'Transport', rental: 'Rental', rental_return: 'Rental return', acquisition: 'Acquisition', sale: 'Sale', shop: 'Shop', customer: 'Customer', equipment: 'Equipment', ticket: 'Work order', paper: 'Finished paperwork',
};
export const subjectSchema = z.enum(['shop', 'customer', 'equipment', 'ticket', 'paper', 'acquisition', 'rental', 'transport', 'finance']);
export type Subject = z.infer<typeof subjectSchema>;
export type Context = { subject: Subject; subjectId: string };
export type Choice = { id: string; name: string; owner?: boolean };
export const optionsSchema = z.array(z.object({ id: z.string(), name: z.string() }));
export const decisions = { verify: 'Verified', reject: 'Rejected', revoke: 'Revoked' };
export const actions = {
  ...decisions, request: 'Requested', assign: 'Assigned', flag: 'Team notice added', clear: 'Team notice cleared',
  archive: 'Archived', rename: 'Title updated', upload: 'Uploaded', link: 'Linked', withdraw: 'Link withdrawn',
};
export type Change = Exclude<keyof typeof actions, 'upload' | 'request'>;
const dates = {
  validFrom: z.string().nullable(), expiresOn: z.string().nullable(), reviewOn: z.string().nullable(),
};
const decision = z.enum(['verify', 'reject', 'revoke']).nullable();
const versionSchema = z.object({
  id: z.string(), version: z.number(), contentType: z.string(), bytes: z.number(), sha256: z.string(),
  uploadedBy: z.string(), uploadedAt: z.string(), terms: z.string().nullable(), decision, ...dates,
});
export type Version = z.infer<typeof versionSchema>;
const summary = z.object({
  id: z.string(), kind: z.string(), title: z.string(), purpose: z.string().nullable(),
  followDriveTitle: z.boolean().optional(), driveId: z.string().nullish(), driveFolder: z.string().nullish(), driveHash: z.string().nullish(),
  subject: subjectSchema, subjectId: z.string(), subjectName: z.string(),
  assignedTo: z.string(), assignedName: z.string(), revision: z.number(), flagged: z.boolean(),
  archived: z.boolean(), version: z.number(), decision, neededBy: z.string().nullable(), ...dates,
});
export const overviewSchema = z.array(summary.pick({
  archived: true, neededBy: true, version: true, decision: true, validFrom: true, expiresOn: true, reviewOn: true,
}).extend({ linked: z.boolean(), revoked: z.boolean() }));
const pin = z.object({ version: z.number(), usedOn: z.string(), revoked: z.boolean() });
export const listSchema = z.object({
  reviewers: z.array(z.object({ id: z.string(), name: z.string(), owner: z.boolean() })), context: z.string().nullable(), owner: z.boolean(),
  documents: z.array(summary.extend({ linked: z.array(pin) })),
});
export const detailSchema = summary.extend({
  versions: z.array(versionSchema),
  events: z.array(z.object({
    action: z.string(), actor: z.string(), version: z.number().nullable(), note: z.string().nullable(), at: z.string(),
  })),
  uses: z.array(pin.extend({
    target: z.union([subjectSchema, z.literal('sale'), z.literal('rental_return')]), id: z.string(), name: z.string(), actor: z.string(), at: z.string(), reason: z.string(),
    useId: z.string(), withdrawnAt: z.string().nullable(), withdrawnBy: z.string().nullable(), withdrawalReason: z.string().nullable(),
  })),
});
export type DocumentDetail = z.infer<typeof detailSchema>;
export type Summary = z.infer<typeof summary>;

export function caption(options: Record<string, string>, key: string) {
  return Object.hasOwn(options, key) ? options[key] : key;
}

export function canUse(version: Pick<Version, 'decision' | 'expiresOn' | 'validFrom' | 'reviewOn'>, day: string) {
  return Boolean(day && version.decision === 'verify' &&
    (!version.validFrom || day >= version.validFrom) &&
    (!version.expiresOn || day <= version.expiresOn) &&
    (!version.reviewOn || day < version.reviewOn));
}

export function track(doc: Pick<Summary, 'driveId' | 'archived' | 'version' | 'neededBy' | 'decision' | 'reviewOn' | 'validFrom' | 'expiresOn'>, today: string) {
  const soon = new Date(Date.parse(today + 'T00:00:00Z') + 30 * 86400000).toISOString().slice(0, 10);
  if (doc.archived) return { group: 'Archived', label: 'Archived', priority: 6 };
  if (!doc.version && doc.driveId) return { group: 'References', label: 'Drive link only', priority: 5 };
  if (!doc.version || doc.decision === 'reject' || doc.decision === 'revoke') {
    const late = doc.neededBy && doc.neededBy < today;
    return { group: 'Needs action', label: !doc.version ? late ? 'Missing · overdue' : 'Missing'
      : doc.decision === 'reject' ? 'Rejected' : 'Revoked', priority: 0, date: doc.neededBy, event: 'Needed' };
  }
  if (doc.expiresOn && doc.expiresOn < today)
    return { group: 'Needs action', label: 'Expired', priority: 0, date: doc.expiresOn, event: 'Expired' };
  if (!doc.decision) return { group: 'Needs action', label: 'Awaiting review', priority: 1, date: doc.neededBy, event: 'Needed' };
  if (doc.reviewOn && doc.reviewOn <= today)
    return { group: 'Needs action', label: 'Review due', priority: 1, date: doc.reviewOn, event: 'Review' };
  if (doc.validFrom && doc.validFrom > today)
    return { group: 'Upcoming', label: 'Not yet valid', priority: 3, date: doc.validFrom, event: 'Starts' };
  const review = doc.reviewOn && (!doc.expiresOn || doc.reviewOn <= doc.expiresOn);
  const date = review ? doc.reviewOn : doc.expiresOn;
  const event = review ? 'Review' : 'Expires';
  if (date && date <= soon) return { group: 'Upcoming', label: event + ' soon', date, event, priority: 2 };
  return { group: 'Current', label: 'Verified', date, event, priority: 4 };
}

export function pathFor(context?: Context) {
  return '/dashboard/private-evidence' + (context ? '?' + new URLSearchParams(context).toString() : '');
}
