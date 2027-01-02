import { supabase } from '@/integrations/supabase/client';
import {
  getQrTokenSecret,
  rotateQrTokenViaRpc,
} from '@/features/public-forms/qrTokenSecretsService';
import { parseQuickFormData, type QuickFormData } from '@/features/quick-forms/types/quickForm';
import type { Database, Tables } from '@/integrations/supabase/types';

type QuickFormUpdate = Database['public']['Tables']['quick_forms']['Update'];

export type QuickForm = Omit<Tables<'quick_forms'>, 'form_data'> & {
  form_data: QuickFormData;
};

function mapQuickFormRow(row: Tables<'quick_forms'>): QuickForm {
  return {
    ...row,
    form_data: parseQuickFormData(row.form_data),
  };
}

export async function listQuickForms(organizationId: string): Promise<QuickForm[]> {
  const { data, error } = await supabase
    .from('quick_forms')
    .select('*')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return (data ?? []).map(mapQuickFormRow);
}

/**
 * Create a quick form via SECURITY DEFINER RPC. The raw QR token is generated
 * and persisted server-side (admin-readable secrets table) so the printable
 * QR link stays available from any device.
 */
export async function createQuickForm(input: {
  organizationId: string;
  name: string;
  description?: string | null;
  formData: QuickFormData;
}): Promise<string> {
  const { data, error } = await supabase.rpc('create_quick_form', {
    p_organization_id: input.organizationId,
    p_name: input.name,
    p_description: input.description ?? '',
    p_form_data: input.formData,
  });

  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.quick_form_id) {
    throw new Error('Quick form creation failed');
  }

  // The transaction already committed. A failed list reload must not invite another create.
  return row.quick_form_id;
}

export async function updateQuickForm(input: {
  formId: string;
  expectedUpdatedAt: string;
  organizationId: string;
  name?: string;
  description?: string | null;
  formData?: QuickFormData;
  isActive?: boolean;
}): Promise<QuickForm> {
  const updateData: QuickFormUpdate = { updated_at: new Date().toISOString() };
  if (input.name !== undefined) updateData.name = input.name;
  if (input.description !== undefined) updateData.description = input.description;
  if (input.formData !== undefined) updateData.form_data = input.formData;
  if (input.isActive !== undefined) updateData.is_active = input.isActive;

  const { data, error } = await supabase
    .from('quick_forms')
    .update(updateData)
    .eq('id', input.formId)
    .eq('organization_id', input.organizationId)
    .eq('updated_at', input.expectedUpdatedAt)
    .select()
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('The form changed or is no longer available.');
  return mapQuickFormRow(data);
}

export async function deleteQuickForm(formId: string, organizationId: string): Promise<void> {
  const { data, error } = await supabase
    .from('quick_forms')
    .delete()
    .eq('id', formId)
    .eq('organization_id', organizationId)
    .select('id')
    .single();

  if (error) throw error;
  if (data?.id !== formId) throw new Error('Could not confirm form deletion.');
}

export function rotateQuickFormToken(
  formId: string,
  organizationId: string,
): Promise<string> {
  return verifyQuickFormOrgScope(formId, organizationId).then(() =>
    rotateQrTokenViaRpc('rotate_quick_form_token', { p_quick_form_id: formId }),
  );
}

async function verifyQuickFormOrgScope(
  formId: string,
  organizationId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from('quick_forms')
    .select('id')
    .eq('id', formId)
    .eq('organization_id', organizationId)
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new Error('Quick form not found in this organization');
  }
}

/**
 * Fetch the persisted raw QR token for a form. RLS restricts reads to
 * organization owners/admins.
 */
export function getQuickFormToken(
  formId: string,
  organizationId: string,
): Promise<string | null> {
  return getQrTokenSecret('quick_form_token_secrets', 'quick_form_id', formId, organizationId);
}
