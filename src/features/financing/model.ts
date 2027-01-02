import { z } from 'zod';

export const financePath = '/dashboard/financing';
export const financeStages = { open: 'Open', quoted: 'Payoff quoted', paid: 'Awaiting release', released: 'Released', void: 'Voided' };
export const products = { loan: 'Equipment loan', floorplan: 'Floorplan', lien: 'Lien only' };
export const scopes = { unit: 'Specific unit', blanket: 'Blanket or shared claim', title: 'Title lien' };
export const policy = { prohibited: 'Rental prohibited', permission: 'Written permission required' };
export const purposes = {
  contract: 'finance_agreement', filing: 'financing_statement', permission: 'rental_consent',
  quote: 'payoff', settlement: 'payment_confirmation', release: 'lien_release',
};
export const ledgerActions = {
  create: 'Record opened', import: 'Imported from purchase', sale: 'Settled on sale', terms: 'Terms reviewed',
  attach: 'Evidence linked', payment: 'Principal payment', quote: 'Payoff letter recorded', settle: 'Payoff recorded',
  release: 'Written release recorded', reverse: 'Payment reversed', replace: 'Evidence corrected', void: 'Entry voided',
};
const nullable = z.string().nullable();
const fields = z.record(z.string(), z.string());
const record = z.object({
  id: z.string(), equipment: z.string(), name: z.string(), serial: nullable, trade: nullable,
  mode: z.enum(['intake', 'ledger', 'sale']), stage: z.enum(['open', 'quoted', 'paid', 'released', 'void']),
  revision: z.number(), lender: z.string(), reference: nullable, kind: z.enum(['loan', 'floorplan', 'lien']),
  balance: z.number().int().nonnegative(), due: nullable, next: nullable, review: nullable, until: nullable,
  rental: nullable, filing: nullable, updated: z.string(), alerts: z.array(z.string()),
});
export const financeRows = z.array(record);
export const financeUnits = z.array(z.object({ id: z.string(), name: z.string(), serial: z.string() }));
export const financeRecord = record.extend({
  terms: fields, quote: fields, settlement: fields, clearance: fields, proofs: fields,
  options: z.array(z.object({ id: z.string(), kind: z.string(), document: z.string(), title: z.string(), version: z.number(),
    valid: z.boolean(), pinned: z.boolean(), starts: nullable, review: nullable, expires: nullable })),
  events: z.array(z.object({ revision: z.number(), action: z.string(), actor: z.string(), at: z.string(), entry: fields, balance: z.number() })),
});
export type FinanceRow = z.infer<typeof record>;
export type FinanceRecord = z.infer<typeof financeRecord>;
export type LedgerAction = Exclude<keyof typeof ledgerActions, 'import' | 'sale' | 'create'>;
export type Purpose = keyof typeof purposes;
const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const dollars = (cents: number) => fmt.format(cents / 100);
export const outstanding = (row: FinanceRow) => row.stage !== 'released' && row.stage !== 'void';
export function nextReview(row: FinanceRow) {
  if (!outstanding(row)) return;
  const calendar = [
    { label: 'Filing review', date: row.review },
    { label: 'Payment', date: row.stage === 'paid' ? null : row.next },
    { label: 'Payoff due', date: row.stage === 'paid' ? null : row.due },
    { label: 'Quote ends', date: row.stage === 'quoted' ? row.until : null },
  ];
  return calendar.filter(entry => entry.date).sort((a,b) => (a.date ?? '').localeCompare(b.date ?? ''))[0];
}

export function inGroup(row: FinanceRow, key: string, today: string) {
  const date = nextReview(row)?.date;
  if (key === 'active') return outstanding(row);
  if (key === 'review') return row.alerts.length > 0;
  if (key === 'late') return !!date && date < today;
  if (key === 'soon') return !!date && date >= today && Date.parse(date) - Date.parse(today) <= 30 * 86400000;
  return key === 'all' || row.stage === key;
}

export function evidenceSlots(file: FinanceRecord, replace: boolean) {
  return (Object.keys(purposes) as Purpose[]).filter(key => {
    if (file.proofs[key]) return replace;
    return !replace && (key === 'contract' || (key === 'filing' && !!file.filing) ||
      (key === 'permission' && file.rental === 'permission'));
  });
}

export function actionsFor(file: FinanceRecord): LedgerAction[] {
  if (file.mode === 'sale' || file.stage === 'void') return [];
  if (file.mode === 'intake') return ['terms'];
  if (file.stage === 'released') return ['replace'];
  const actions: LedgerAction[] = ['terms'];
  if (evidenceSlots(file, false).length) actions.push('attach');
  if (file.stage === 'paid' || file.kind === 'lien') actions.push('release');
  else {
    if (file.balance > 0) actions.push('payment');
    if (file.events.find(e => ['payment','reverse','quote'].includes(e.action))?.action === 'payment') actions.push('reverse');
    actions.push('quote');
    if (file.stage === 'quoted') actions.push('settle');
  }
  if (Object.keys(file.proofs).length) actions.push('replace');
  if (file.events[0]?.action === 'create' && file.revision === 1) actions.push('void');
  return actions;
}
