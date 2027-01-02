import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { validateStorageQuota } from '@/utils/storageQuota';
import { rpc } from './api';
import { validateFile } from './sources';

const drafts = z.array(z.object({ id:z.string().uuid(), name:z.string(), mixed:z.boolean(), split:z.boolean() }));
export type PersonalDraft = z.infer<typeof drafts>[number];
const bucket = () => supabase.storage.from('paperwork-drafts');
const location = (org: string, user: string, id: string) => [org,user,id].join('/');

export function mixedApproval(text: string) {
  return /\b(?:approv\w*|purchase order|po|billable)\b/i.test(text) &&
    /\b(?:rework|warranty|no[ -]charge|do not bill|internal cost)\b/i.test(text);
}
export async function myDrafts(org: string) {
  return drafts.parse(await rpc(org,'drafts'));
}
export async function keepDraft(org: string, user: string, file: File, mixed: boolean) {
  validateFile(file);
  await validateStorageQuota(org,file.size);
  const id = crypto.randomUUID();
  const {error} = await bucket().upload(location(org,user,id),file,{
    contentType:file.type, upsert:false, cacheControl:'0', metadata:{originalName:file.name,mixed},
  });
  if (error) throw new Error('Draft upload failed. Your selection is still here. Try again.');
  return {id,name:file.name,mixed,split:false};
}
export async function reopen(org: string, user: string, draft: PersonalDraft) {
  const {data,error} = await bucket().download(location(org,user,draft.id));
  if (error || !data) throw new Error('Cannot open this draft. Refresh your drafts and retry.');
  const file = new File([data],draft.name,{type:data.type});
  validateFile(file);
  return file;
}
export async function discard(org: string, user: string, id: string) {
  const {data,error} = await bucket().remove([location(org,user,id)]);
  if (error || !data?.length) throw new Error('Could not remove this draft. Refresh and check your drafts.');
}
