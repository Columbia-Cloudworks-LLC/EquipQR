import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { downloadBlob } from '@/utils/exportUtils';
import { validateStorageQuota } from '@/utils/storageQuota';

export const categories = {
  manual: 'Service manual',
  schematic: 'Schematic',
  warranty: 'Warranty',
  other: 'Reference',
};
export type Category = keyof typeof categories;
export const categorySchema = z.enum(['manual','schematic','warranty','other']);
export const manualSchema = z.object({
  id: z.string(), name: z.string(), category: categorySchema, size: z.number(),
  version: z.number(), path: z.string().nullable(), driveId: z.string().nullable(),
});
export type Manual = z.infer<typeof manualSchema>;
const bucket = () => supabase.storage.from('equipment-manuals');
type Params = Record<string, Json | undefined>;

// These publication conflicts need a fresh catalog check before the reviewer can
// treat them as an approval. Other failures keep their normal retry behavior.
export class ManualApprovalConflict extends Error {}

export async function libraryAction(org: string, action: string, params: Params = {}) {
  const { data, error } = await supabase.rpc('equipment_manuals', {
    p_org: org, p_action: action, p_params: params,
  });
  if (error?.code === 'P0001' && (action==='create' || action==='publish') &&
      (error.message==='PDF already saved. Refresh and use the library copy.' ||
       error.message==='Manual changed. Refresh the library and review again.')) {
    throw new ManualApprovalConflict(error.message);
  }
  if (error) throw new Error(error.code === 'P0001' ? error.message :
    'Could not update or open the library. Check access and refresh.');
  return data;
}

export async function listManuals(org: string, equipment: string) {
  return manualSchema.array().parse(await libraryAction(org,'list',{ equipment }));
}

export async function validatePdf(file: Blob) {
  if (file.size > 25 * 1024 * 1024) throw new Error('Choose a PDF up to 25 MB.');
  if (await file.slice(0,5).text() !== '%PDF-') throw new Error('Choose a valid PDF file.');
}

// A racing Drive import can commit its assignments without registering its upload.
const publication = z.union([z.string(), z.object({
  alreadyApproved:z.string(), added:z.number().int().nonnegative(),
})]);

export async function saveManual(org: string, params: Params, file?: File) {
  const action = params.id ? 'publish' : 'create';
  if (!file) return z.string().parse(await libraryAction(org,action,params));
  await validatePdf(file);
  await validateStorageQuota(org,file.size);
  const path = org + '/library/' + crypto.randomUUID() + '.pdf';
  const { error } = await bucket().upload(path,file,{ upsert:false, contentType:'application/pdf' });
  if (error) throw new Error('Could not upload this PDF. Check your connection and access.');
  let registered=false;
  try {
    const result=publication.parse(await libraryAction(org,action,{ ...params,path }));
    registered=typeof result==='string';
    return result;
  } finally {
    // A merged approval uses the winner's file. Storage also protects a
    // registered version if a successful publication lost its response.
    if (!registered) await bucket().remove([path]).catch(() => undefined);
  }
}

export async function readPdf(path: string) {
  const { data,error } = await bucket().download(path);
  if (error) throw new Error('Could not download this PDF. Check that it is still attached.');
  await validatePdf(data);
  return data;
}

export async function downloadPdf(file: { path: string | null; name: string }, saved?: Blob) {
  if (!file.path) throw new Error('Open this link in Drive.');
  downloadBlob(saved ?? await readPdf(file.path),file.name.replace(/\.pdf$/i,'') + '.pdf');
}

export async function detach(org: string, equipment: string, id: string) {
  await libraryAction(org,'assign',{ id,detach:[equipment] });
}
