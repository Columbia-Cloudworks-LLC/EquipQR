import { supabase } from '@/integrations/supabase/client';
import { downloadBlob } from '@/utils/exportUtils';
import { validateStorageQuota } from '@/utils/storageQuota';

export const categories = {
  manual: 'Service manual',
  schematic: 'Schematic',
  warranty: 'Warranty',
  other: 'Reference',
};
export type Category = keyof typeof categories;
const bucket = () => supabase.storage.from('equipment-manuals');
const maxBytes = 25 * 1024 * 1024;
const pageSize = 100;

export interface Manual {
  path: string;
  name: string;
  category: string;
  size: number;
}

function fileName(name: string) {
  const base = name.replace(/\.pdf$/i, '').normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-zA-Z0-9 ._-]+/g, ' ').replace(/\s+/g, ' ').slice(0, 96).replace(/^[ .]+|[ .]+$/g, '');
  return (base || 'Document') + '.pdf';
}

export async function validatePdf(file: Blob) {
  if (file.size > maxBytes) throw new Error('Choose a PDF up to 25 MB.');
  if (await file.slice(0, 5).text() !== '%PDF-') throw new Error('Choose a valid PDF file.');
}

export async function listManuals(org: string, equipment: string) {
  const folder = org + '/' + equipment;
  const files: Manual[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await bucket().list(folder, { limit: pageSize, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw error;
    for (const object of data) {
      const match = /^[\da-f-]{36}--(manual|schematic|warranty|other)--([^/]+\.pdf)$/.exec(object.name);
      if (!match || !object.id) continue;
      files.push({
        path: folder + '/' + object.name,
        name: match[2],
        category: categories[match[1] as Category],
        size: Number(object.metadata?.size ?? 0),
      });
    }
    if (data.length < pageSize) return files.sort((a, b) => a.name.localeCompare(b.name));
  }
}

export async function attachPdf(org: string, equipment: string, category: Category, file: File) {
  await validatePdf(file);
  await validateStorageQuota(org, file.size);
  const path = [org, equipment, [crypto.randomUUID(), category, fileName(file.name)].join('--')].join('/');
  const { error } = await bucket().upload(path, file, { upsert: false, contentType: 'application/pdf' });
  if (error) throw new Error('Could not upload this PDF. Check your connection and access.');
}

export async function downloadPdf(file: Manual) {
  // Resolve permissions on every download. Do not place links in the QR payload or offline cache.
  const { data, error } = await bucket().download(file.path);
  if (error) throw new Error('Could not download this PDF. It may have been removed.');
  await validatePdf(data);
  downloadBlob(data, file.name);
}

export async function removeManuals(files: Manual[]) {
  for (let start = 0; start < files.length; start += pageSize) {
    const paths = files.slice(start, start + pageSize).map(f => f.path);
    const { data, error } = await bucket().remove(paths);
    if (error || data.length !== paths.length) throw new Error('Could not remove all selected PDFs. Refresh and try again.');
  }
}
