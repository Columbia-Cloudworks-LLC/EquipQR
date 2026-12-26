import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';

const categories = z.enum(['labor', 'part', 'supply', 'travel', 'mileage', 'fee']);
const text = z.string().trim().min(1);
const checklist = z
  .object({
    ready: z.boolean(),
    environment: z.string(),
    realmId: text.nullable(),
    company: text.nullable(),
    payer: text.nullable(),
    customerId: text.nullable(),
    taxStatus: text.nullable(),
    salesTax: text.nullish(),
    taxIssue: text.nullish(),
    issues: z.array(z.string()),
    items: z
      .array(
        z.object({
          kind: categories,
          name: text,
          ready: z.boolean(),
          taxable: z.boolean().nullable(),
          issue: z.string().nullish(),
        }),
      )
      .length(6),
  })
  .refine(
    (s) =>
      new Set(s.items.map((i) => i.kind)).size === 6 &&
      (!s.ready ||
        (s.realmId &&
          s.company &&
          s.payer &&
          s.customerId &&
          s.taxStatus &&
          s.issues.length === 0 &&
          s.items.every((i) => i.ready && i.taxable !== null))),
  );
const address = z.object({ line1: text, city: text, state: text, postalCode: text });
const review = z.object({
  type: z.enum(['customer', 'item']),
  name: text,
  company: text,
  realmId: text,
  environment: z.literal('sandbox'),
  taxable: z.boolean(),
  incomeId: text.optional(),
  incomeName: text.optional(),
  address: address.optional(),
  fingerprint: text,
  id: text.optional(),
});
export type Readiness = z.infer<typeof checklist>;
export type SetupReview = z.infer<typeof review>;
export type SetupTarget =
  | { type: 'item'; kind: z.infer<typeof categories>; taxable: boolean }
  | { type: 'customer'; name: string; taxable: boolean; address: z.infer<typeof address> };

async function ownerCall(organizationId: string, action: string, params: object) {
  const { data, error } = await supabase.functions.invoke<{
    success?: boolean;
    readiness?: unknown;
    setup?: unknown;
    error?: string;
  }>('quickbooks-export-invoice', { body: { organizationId, action, ...params } });
  if (error || !data?.success) {
    const body: unknown =
      error?.context instanceof Response
        ? await error.context
            .clone()
            .json()
            .catch(() => null)
        : null;
    const reason = z.object({ error: text }).safeParse(body);
    throw new Error(
      reason.success
        ? reason.data.error
        : data?.error || 'QuickBooks could not confirm the result. Check the company before trying again.',
    );
  }
  return data;
}

export async function inspectTeam(org: string, teamId: string): Promise<Readiness> {
  const result = checklist.safeParse((await ownerCall(org, 'paperwork_readiness', { teamId })).readiness);
  if (!result.success) throw new Error('No complete setup report returned. Check the QuickBooks connection.');
  return result.data;
}

export async function sandboxStep(
  org: string,
  check: Readiness,
  target: SetupTarget,
  prior?: SetupReview,
): Promise<SetupReview> {
  const { realmId, company } = check;
  if (check.environment !== 'sandbox' || !realmId || !company) throw new Error('Check the sandbox company first.');
  const name =
    target.type === 'customer' ? target.name : check.items.find((i) => i.kind === target.kind && !i.ready)?.name;
  if (
    !name ||
    (prior &&
      (prior.name !== name ||
        prior.realmId !== realmId ||
        prior.taxable !== target.taxable ||
        prior.type !== target.type ||
        prior.company !== company))
  )
    throw new Error('Review this change again before creating the record.');
  const result = review.safeParse(
    (
      await ownerCall(org, prior ? 'paperwork_setup_confirm' : 'paperwork_setup_review', {
        realmId,
        target,
        fingerprint: prior?.fingerprint,
      })
    ).setup,
  );
  const value = result.data;
  if (
    !value ||
    value.type !== target.type ||
    value.realmId !== realmId ||
    value.company !== company ||
    value.name !== name ||
    value.taxable !== target.taxable ||
    (target.type === 'item'
      ? !value.incomeId || !value.incomeName
      : !value.address ||
        value.address.line1 !== target.address.line1 ||
        value.address.city !== target.address.city ||
        value.address.state !== target.address.state ||
        value.address.postalCode !== target.address.postalCode) ||
    (prior ? !value.id || value.incomeId !== prior.incomeId : !!value.id)
  )
    throw new Error('The returned sandbox record did not match the review. Check the company before continuing.');
  return value;
}
