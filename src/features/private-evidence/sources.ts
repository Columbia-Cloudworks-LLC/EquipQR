import { supabase } from '@/integrations/supabase/client';
import { validateStorageQuota } from '@/utils/storageQuota';
import { catalogSchema, inboxSchema, titleFromFilename, type DriveItem, type Filing, type Selection } from './intake';
import { change, detail, rpc, upload } from './api';
import { type Context } from './model';

export const catalog = async (org: string) => catalogSchema.parse(await rpc(org,'catalog'));
export const inbox = async (org: string) => inboxSchema.parse(await rpc(org,'inbox'));
export async function refreshDrive(org: string, options?: { folder: string; automatic: boolean; recursive: boolean }, manuals = false) {
  const { data, error } = await supabase.functions.invoke<{ started: boolean }>('private-document-drive',
    { body: { org, action: options ? 'connect' : 'scan', ...options, collection: manuals ? 'manuals' : undefined } });
  if (error || !data?.started) throw new Error('Check the connected Workspace account, folder access or a scan in progress.');
}
export function validateFile(file: File, imageOnly = false) {
  if (!file.size || file.size > 10485760 || !['image/jpeg','image/png',...imageOnly ? [] : ['application/pdf']].includes(file.type))
    throw new Error(imageOnly ? 'Choose a JPEG or PNG up to 10 MB.' : 'Choose a PDF, JPEG or PNG up to 10 MB.');
}
export async function fingerprint(blob: Blob) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return Array.from(bytes, x => x.toString(16).padStart(2,'0')).join('');
}
export async function fromDrive(org: string, item: DriveItem, manualPdf?: (file: File) => Promise<void>) {
  const { data, error } = await supabase.functions.invoke<Blob>('private-document-drive',
    { body: { org, id: item.id, action: 'download', collection: manualPdf ? 'manuals' : undefined } });
  if (error || !(data instanceof Blob) || data.size !== item.size || await fingerprint(data) !== item.hash)
    throw new Error('Drive file changed or unavailable. Scan the folder again.');
  const file = new File([data], item.name, { type: item.mime });
  if (manualPdf) await manualPdf(file);
  else validateFile(file);
  return file;
}
export async function fileDocument(org: string, selection: Selection, filing: Filing, reference = false, review?: string) {
  const { target, title, kind, dates, renewal } = filing;
  if (!target || !title.trim() || !kind) throw new Error('Choose a record, type and title.');
  if (!reference && dates.validFrom && dates.expiresOn && dates.expiresOn < dates.validFrom)
    throw new Error('Check the coverage dates.');
  const file = reference ? undefined : selection.file ?? (selection.item ? await fromDrive(org, selection.item) : undefined);
  if (!file && (!reference || !selection.driveId || renewal)) throw new Error('Choose a file to save a copy.');
  if (file) {
    validateFile(file);
    await validateStorageQuota(org,file.size);
  }
  const context: Context = { subject: target.subject, subjectId: target.subjectId };
  const doc = renewal ?? await change(org, 'create', {
    ...context, title, kind, driveId: selection.driveId,
    ...(selection.driveId && { followDriveTitle: title === titleFromFilename(selection.name) }),
  });
  if (!file) return { doc, version: undefined };
  try {
    const fields = Object.fromEntries(Object.entries({ ...dates, driveId: selection.driveId })
      .filter((pair): pair is [string, string] => !!pair[1]));
    const versionId = await upload(org, doc.id, doc.revision, file, fields);
    const current = await detail(org, doc.id);
    if (!review) return { doc: current, version: current.versions.find(v => v.id === versionId) };
    const verified = await change(org, 'verify', { id: doc.id, revision: current.revision, versionId, note: review });
    const version = verified.versions.find(v => v.id === versionId && v.decision === 'verify');
    if (!version) throw new Error('Verification unavailable');
    return { doc: verified, version };
  } catch {
    throw new Error('Record exists. Check its versions in Private documents before retrying.');
  }
}
