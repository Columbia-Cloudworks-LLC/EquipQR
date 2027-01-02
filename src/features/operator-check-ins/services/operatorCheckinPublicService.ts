import { PublicFormLoadError } from '@/features/public-forms/publicFormLoadError';
import { supabase } from '@/integrations/supabase/client';
import type {
  CapturedFieldValue,
  OperatorChecklistAnswer,
  OperatorChecklistDataField,
  OperatorChecklistTemplateItem,
} from '@/features/operator-check-ins/types/operatorChecklist';

export interface OperatorCheckinLoadResponse {
  revision: string;
  template: {
    id: string;
    name: string;
    description: string | null;
    checklistItems: OperatorChecklistTemplateItem[];
    dataFields: OperatorChecklistDataField[];
  };
  equipmentPreviewFields: CapturedFieldValue[];
  locationCollectionEnabled: boolean;
  captchaRequired: boolean;
  complianceNotice: string;
  alreadySubmittedToday?: boolean;
  lastSubmittedAt?: string | null;
}

function getInvokeErrorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === 'object' && 'error' in data) {
    const message = (data as { error?: unknown }).error;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

export async function loadOperatorCheckinForm(token: string): Promise<OperatorCheckinLoadResponse> {
  const { data, error } = await supabase.functions.invoke('operator-check-in', {
    body: { action: 'load', token },
  });

  if (error) throw new PublicFormLoadError(error.context?.status);
  if (!data?.revision || !Array.isArray(data.template?.dataFields) || !Array.isArray(data.template?.checklistItems)) {
    throw new PublicFormLoadError();
  }
  return data as OperatorCheckinLoadResponse;
}

export async function submitOperatorCheckin(input: {
  token: string;
  revision: string;
  operatorFieldValues: Record<string, unknown>;
  checklistAnswers: OperatorChecklistAnswer[];
  clientTimezone?: string;
  latitude?: number | null;
  longitude?: number | null;
  captchaToken?: string;
}): Promise<{ submissionId: string; submittedAt: string } | { alreadyRecorded: true }> {
  const { data, error } = await supabase.functions.invoke('operator-check-in', {
    body: {
      action: 'submit',
      ...input,
      requestFingerprint: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 128) : null,
    },
  });

  if (error) {
    // A second operator may have finished while this form was open.
    const status = error.context?.status;
    if (status === 409) return { alreadyRecorded: true };
    if (status === 412) throw new Error('This check-in changed. Reload and review the new questions before submitting.');
    if (status === 429) throw new Error('Too many check-ins. Please try again later.');
    if (status === 400) throw new Error('Check the answers and try again.');
    if (status === 403) throw new Error('Complete verification again before submitting.');
    if (status === 404) throw new Error('This check-in is no longer available. Ask the shop for a new code.');
    throw new Error('Unable to submit check-in. Check your connection and try again.');
  }
  if (data?.success !== true || !data.submissionId) {
    throw new Error(getInvokeErrorMessage(data, 'Submission failed'));
  }
  return { submissionId: data.submissionId, submittedAt: data.submittedAt };
}
