import { z } from 'zod';

const signedLine = z.object({ description: z.string(), quantity: z.number(), cents: z.number().int() });

export const approvalSchema = z.object({
  state: z.enum(['review', 'matched', 'resolved']),
  reason: z.enum(['unsigned', 'legacy', 'payer', 'source', 'lines']).optional(),
  key: z.string().min(1),
  latestRevision: z.number().int(),
  latestState: z.string(),
  revision: z.number().int().optional(),
  decidedAt: z.string().optional(),
  reviewedAt: z.string().optional(),
  evidence: z.string().optional(),
  total: z.number().int().optional(),
  proposedCents: z.number().int().optional(),
  lines: z.array(signedLine).optional(),
});

export type Approval = z.infer<typeof approvalSchema>;
export type Charge = { description: string; quantity: number; cents: number | null };

const label = (line: Charge) => line.description.trim().replace(/\s+/g, ' ').toLowerCase();

// Cancel exact occurrences before pairing remaining quantities or prices.
// Otherwise a repeated part can hide a substitution or appear changed twice.
export function compareCharges(approved: Charge[], proposed: Charge[]) {
  const added = [...proposed];
  const remaining = approved.filter(before => {
    const index = added.findIndex(after => label(before) === label(after)
      && before.quantity === after.quantity && before.cents === after.cents);
    if (index === -1) return true;
    added.splice(index, 1);
    return false;
  });
  const changed: { before: Charge; after: Charge }[] = [];
  const removed = remaining.filter(before => {
    const index = added.findIndex(after => label(before) === label(after));
    if (index === -1) return true;
    changed.push({ before, after: added.splice(index, 1)[0] });
    return false;
  });
  return { changed, added, removed };
}
