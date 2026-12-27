import { PublicFormLoadError } from '@/features/public-forms/publicFormLoadError';
import { supabase } from '@/integrations/supabase/client';
import type { QuickFormField } from '@/features/quick-forms/types/quickForm';

export interface QuickFormPublicLoadResult {
  revision: string;
  form: {
    id: string;
    name: string;
    description: string | null;
    organizationName: string;
    fields: QuickFormField[];
    collectLocation: boolean;
  };
  captchaRequired: boolean;
}

export interface QuickFormPublicSubmitInput {
  revision: string;
  token: string;
  fieldValues: Record<string, unknown>;
  clientTimezone?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  captchaToken?: string;
}

export interface QuickFormPublicSubmitResult {
  success: boolean;
  submissionId: string;
  submittedAt: string;
}

async function invokeQuickForm<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('quick-form', { body });
  if (error) {
    const status = error.context?.status;
    if (body.action === 'load') throw new PublicFormLoadError(status);
    if (status === 412) throw new Error('This form changed. Reload and review the new questions before submitting.');
    if (status === 429) {
      throw new Error('Too many submissions. Wait 10 minutes after the last entry, or an hour if the link reached five entries.');
    }
    if (status === 403) throw new Error('Complete verification again before submitting.');
    if (status === 404) throw new Error('This form is no longer available. Ask the shop for a new code.');
    if (status === 400) throw new Error('Check the answers and try again.');
    throw new Error('Could not confirm the submission. Check with the shop before trying again.');
  }
  return data as T;
}

export async function loadQuickForm(token: string): Promise<QuickFormPublicLoadResult> {
  const data = await invokeQuickForm<QuickFormPublicLoadResult>({ action: 'load', token });
  if (!data?.revision || !Array.isArray(data.form?.fields)) throw new PublicFormLoadError();
  return data;
}

export async function submitQuickForm(
  input: QuickFormPublicSubmitInput,
): Promise<QuickFormPublicSubmitResult> {
  const result = await invokeQuickForm<QuickFormPublicSubmitResult>({
    action: 'submit',
    token: input.token,
    revision: input.revision,
    fieldValues: input.fieldValues,
    clientTimezone: input.clientTimezone ?? null,
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
    captchaToken: input.captchaToken,
  });
  if (result?.success !== true || !result.submissionId) {
    throw new Error('Could not confirm the submission. Check with the shop before trying again.');
  }
  return result;
}
