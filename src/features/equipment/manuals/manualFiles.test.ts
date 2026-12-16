import { beforeEach, describe, expect, it, vi } from 'vitest';
import { attachPdf, downloadPdf, listManuals, removeManuals, validatePdf } from './manualFiles';

const storage = vi.hoisted(() => ({
  list: vi.fn(), remove: vi.fn(), download: vi.fn(), upload: vi.fn(), save: vi.fn(), quota: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { storage: { from: (bucket: string) => {
    if (bucket !== 'equipment-manuals') throw new Error('Unexpected bucket');
    return storage;
  } } },
}));
vi.mock('@/utils/exportUtils', () => ({ downloadBlob: storage.save }));
vi.mock('@/utils/storageQuota', () => ({ validateStorageQuota: storage.quota }));

const name = '40200510-1c27-45b2-9aab-031918400001--manual--Test--1.pdf';
const doc = { name: 'Test--1.pdf', category: 'Service manual', path: 'org/machine/' + name, size: 9 };
const pdf = new File(['%PDF-1.6\n'], 'Hydráulic / test.PDF', { type: 'application/pdf' });

describe('private equipment files', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('checks PDF contents, size and available space before uploading', async () => {
    await expect(validatePdf(new Blob(['not a PDF'], { type: 'application/pdf' }))).rejects.toThrow('valid PDF');
    await expect(validatePdf(new Blob([new Uint8Array(25 * 1024 * 1024 + 1)]))).rejects.toThrow('25 MB');
    storage.quota.mockRejectedValueOnce(new Error('Storage limit reached'));
    await expect(attachPdf('org', 'machine', 'manual', pdf)).rejects.toThrow('Storage limit');
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it('uses separate paths for duplicate names and never upserts', async () => {
    storage.upload.mockResolvedValue({ error: null });
    await attachPdf('org', 'machine', 'schematic', pdf);
    await attachPdf('org', 'machine', 'schematic', pdf);
    const [[first], [second]] = storage.upload.mock.calls;
    expect(first).toMatch(/^org\/machine\/[\da-f-]{36}--schematic--Hydraulic test\.pdf$/);
    expect(second).not.toBe(first);
    expect(storage.upload).toHaveBeenCalledWith(first, pdf, { contentType: 'application/pdf', upsert: false });
    expect(storage.quota).toHaveBeenCalledWith('org', pdf.size);
  });

  it('paginates a folder and only accepts expected PDF paths', async () => {
    storage.list.mockResolvedValueOnce({ data: Array(100).fill({ id: 'one', name, metadata: { size: 9 } }) })
      .mockResolvedValueOnce({ data: [{ id: 'two', name: name.replace('Test', 'Second') }, { name: 'not-a-doc' }] });
    const files = await listManuals('org', 'machine');
    expect(files).toHaveLength(101);
    expect(files).toContainEqual(doc);
    expect(storage.list).toHaveBeenLastCalledWith('org/machine', expect.objectContaining({ offset: 100 }));
  });

  it('uses authenticated downloads and refuses missing objects', async () => {
    storage.download.mockResolvedValueOnce({ data: pdf }).mockResolvedValueOnce({ error: new Error('Access denied') });
    await downloadPdf(doc);
    expect(storage.download).toHaveBeenCalledWith(doc.path);
    expect(storage.save).toHaveBeenCalledWith(pdf, doc.name);
    await expect(downloadPdf(doc)).rejects.toThrow('download');
    expect(storage.save).toHaveBeenCalledTimes(1);
  });

  it('does not report success when storage silently denies a deletion', async () => {
    storage.remove.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [{}] });
    await expect(removeManuals([doc])).rejects.toThrow('remove');
    await removeManuals([doc]);
    expect(storage.remove).toHaveBeenCalledWith([doc.path]);
  });
});
