import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { downloadBlob } from '@/utils/exportUtils';
import { validateStorageQuota } from '@/utils/storageQuota';
import { detailSchema, listSchema, optionsSchema, overviewSchema, type Context, type Subject, type Change, type Version } from './model';

export const keys = (org: string) => ['private-evidence', org] as const;
export const live = { gcTime: 0, staleTime: 0, retry: false, refetchOnWindowFocus: true } as const;
const maxBytes = 10 * 1024 * 1024;
export const fileTypes = 'application/pdf,image/png,image/jpeg';
type Params = Record<string, Json | undefined>;

export async function rpc(org: string, action: string, params: Params = {}) {
  const { data, error } = await supabase.rpc('private_evidence', {
    p_org: org, p_action: action, p_params: params,
  });
  if (error) throw new Error('Could not open or update this document. Check the current record and your access.');
  return data;
}

export async function overview(org: string, context: Context) {
  return overviewSchema.parse(await rpc(org, 'overview', context));
}
export async function list(org: string, context?: Context) {
  return listSchema.parse(await rpc(org, 'list', context));
}
export async function choices(org: string, subject: Subject, search: string) {
  return optionsSchema.parse(await rpc(org, 'subjects', { subject, search }));
}
export async function detail(org: string, id: string) {
  return detailSchema.parse(await rpc(org, 'details', { id }));
}
export async function change(org: string, action: Change | 'create', params: Params) {
  return detailSchema.parse(await rpc(org, action, params));
}

export async function upload(org: string, id: string, revision: number, file: File, fields: Record<string, string>) {
  if (!file.size || file.size > maxBytes || !fileTypes.split(',').includes(file.type)) {
    throw new Error('Choose a PDF, JPEG or PNG up to 10 MB.');
  }
  await validateStorageQuota(org, file.size);
  const body = new FormData();
  for (const [name, value] of Object.entries({ ...fields, org, id, revision: String(revision), action: 'upload' }))
    body.set(name, value);
  body.set('file', file, 'document');
  const { data, error } = await supabase.functions.invoke<{ versionId: string }>('private-evidence-file', { body });
  if (error || !data?.versionId) throw new Error('Upload unconfirmed. Check the file and dates, then refresh the versions before retrying.');
  return data.versionId;
}

export async function originalBlob(org: string, id: string, version: Pick<Version, 'id' | 'contentType' | 'bytes'>) {
  const body = new FormData();
  for (const [key, value] of Object.entries({ org, id, action: 'download', versionId: version.id })) body.set(key, value);
  const { data, error } = await supabase.functions.invoke<Blob>('private-evidence-file', { body });
  if (error || !(data instanceof Blob) || data.size !== version.bytes) throw new Error('Could not retrieve this private file.');
  return new Blob([data], { type: version.contentType });
}

export async function download(org: string, id: string, version: Version) {
  const blob = await originalBlob(org, id, version);
  const extension = version.contentType === 'application/pdf' ? 'pdf' : version.contentType === 'image/png' ? 'png' : 'jpg';
  downloadBlob(blob, 'document-' + id.slice(-8) + '-v' + version.version + '.' + extension);
}
