import type { ZodType } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import type { Desk, InvoiceReview, Paper, Settings, Slip } from './contract';
import { deskSchema, settingsSchema, slipSchema, reviewSchema } from './responses';

type Action = 'resolve_scope' | 'access' | 'desk' | 'configure' | 'save' | 'commit' | 'issue' | 'reverse' | 'match';

function readReply<T>(schema: ZodType<T>, raw: unknown, message: string): T {
  const result = schema.safeParse(raw);
  if (!result.success) throw new Error(message);
  return result.data;
}

function savedSlip(id: string, raw: unknown): Slip {
  const message = 'No confirmation received. Check the original paper before trying again.';
  const result = readReply(slipSchema, raw, message);
  if (result.id !== id || (result.state === 'posted' && !result.invoice)) throw new Error(message);
  return result;
}

async function deskRpc(org: string, action: Action, params: object = {}) {
  const payload: Json = JSON.parse(JSON.stringify(params));
  const { data, error } = await supabase.rpc('finished_paperwork', {
    p_organization_id: org,
    p_action: action,
    p_params: payload,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function resolveScope(org: string, slip: Slip, evidence: string) {
  return savedSlip(slip.id, await deskRpc(org, 'resolve_scope', {
    id: slip.id, revision: slip.revision, key: slip.approval?.key, evidence,
  }));
}

export async function hasAccess(org: string) {
  return (await deskRpc(org, 'access')) === true;
}

export async function getDesk(org: string): Promise<Desk> {
  return readReply(
    deskSchema,
    await deskRpc(org, 'desk'),
    'Cannot display this stack. Refresh the page and try again.',
  );
}

export async function matchPapers(
  org: string,
  teamId: string,
  ids: { id: string; revision: number }[],
  evidence: string,
): Promise<Desk> {
  return readReply(
    deskSchema,
    await deskRpc(org, 'match', { teamId, ids, evidence }),
    'Refresh to verify the customer matches.',
  );
}

export async function configure(org: string, settings: Settings): Promise<Settings> {
  return readReply(
    settingsSchema,
    await deskRpc(org, 'configure', { settings }),
    'Refresh the shop settings to verify the changes.',
  );
}

export async function saveSlip(org: string, id: string, revision: number, paper: Paper): Promise<Slip> {
  return savedSlip(id, await deskRpc(org, 'save', { id, revision, paper }));
}

export async function commitSlip(org: string, { id, revision }: Slip): Promise<Slip> {
  return savedSlip(id, await deskRpc(org, 'commit', { id, revision }));
}

export async function issueStock(org: string, { id, revision }: Slip): Promise<Slip> {
  return savedSlip(id, await deskRpc(org, 'issue', { id, revision }));
}

export async function reverseStock(org: string, { id, revision }: Slip, reason: string): Promise<Slip> {
  return savedSlip(id, await deskRpc(org, 'reverse', { id, revision, reason }));
}

interface InvoiceReply {
  success?: boolean;
  error?: string;
  review?: unknown;
  slip?: unknown;
}

async function invoice(
  org: string,
  slip: Slip,
  action: 'paperwork_review' | 'paperwork_export' | 'paperwork_check',
  fingerprint?: string,
) {
  const { data, error } = await supabase.functions.invoke<InvoiceReply>('quickbooks-export-invoice', {
    body: {
      organizationId: org,
      id: slip.id,
      revision: slip.revision,
      action,
      fingerprint,
    },
  });
  if (error || !data?.success) {
    let message = data?.error;
    if (error?.context instanceof Response) {
      const body = await error.context
        .clone()
        .json()
        .catch(() => null);
      if (typeof body?.error === 'string') message = body.error;
    }
    throw new Error(
      message ||
        (action === 'paperwork_review'
          ? 'Invoice review is unavailable. Keep this slip saved and try again.'
          : 'No confirmation received. Check the original request before taking any other action.'),
    );
  }
  return data;
}

export async function reviewInvoice(org: string, slip: Slip): Promise<InvoiceReview> {
  return readReply(
    reviewSchema,
    (await invoice(org, slip, 'paperwork_review')).review,
    'Cannot verify the invoice details. Keep the slip saved and try again.',
  );
}

export async function exportInvoice(org: string, slip: Slip, fingerprint: string): Promise<Slip> {
  return savedSlip(slip.id, (await invoice(org, slip, 'paperwork_export', fingerprint)).slip);
}

export async function checkInvoice(org: string, slip: Slip): Promise<Slip> {
  return savedSlip(slip.id, (await invoice(org, slip, 'paperwork_check')).slip);
}
