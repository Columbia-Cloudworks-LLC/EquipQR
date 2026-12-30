import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadPdf, listManuals, saveManual, validatePdf } from './manualFiles';

const store = vi.hoisted(() => ({
  rpc:vi.fn(),remove:vi.fn(),download:vi.fn(),upload:vi.fn(),save:vi.fn(),quota:vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc:store.rpc, storage: { from: (bucket:string) => {
    if (bucket!=='equipment-manuals') throw new Error('Unexpected bucket');
    return store;
  } } },
}));
vi.mock('@/utils/exportUtils',()=>({downloadBlob:store.save}));
vi.mock('@/utils/storageQuota',()=>({validateStorageQuota:store.quota}));

const pdf=new File(['%PDF-1.6\n'],'Hydraulic.pdf',{type:'application/pdf'});
const params={name:pdf.name,category:'manual',attach:['one','two']};
const doc={id:'manual',name:pdf.name,path:'org/library/test.pdf',driveId:null,size:9,category:'manual',version:1};

describe('equipment library storage',()=>{
  beforeEach(()=>{vi.clearAllMocks();store.upload.mockResolvedValue({error:null});});
  it('checks PDF contents, size and quota before upload',async()=>{
    await expect(validatePdf(new Blob(['not a PDF']))).rejects.toThrow('valid PDF');
    await expect(validatePdf(new Blob([new Uint8Array(25 * 1024 * 1024 + 1)]))).rejects.toThrow('25 MB');
    store.quota.mockRejectedValueOnce(new Error('Storage limit reached'));
    await expect(saveManual('org',params,pdf)).rejects.toThrow('Storage limit');
    expect(store.upload).not.toHaveBeenCalled();
  });
  it('uploads once for multiple machines and never overwrites an earlier PDF',async()=>{
    store.rpc.mockResolvedValue({data:'doc'});
    await saveManual('org',params,pdf);
    expect(store.upload).toHaveBeenCalledTimes(1);
    const path=store.upload.mock.calls[0][0];
    expect(path).toMatch(/^org\/library\/[\da-f-]{36}\.pdf$/);
    expect(store.upload).toHaveBeenCalledWith(path,pdf,{contentType:'application/pdf',upsert:false});
    expect(store.rpc).toHaveBeenCalledWith('equipment_manuals',{p_org:'org',p_action:'create',p_params:{...params,path}});
    await saveManual('org',{id:'doc',revision:1},pdf);
    expect(store.upload.mock.calls[1][0]).not.toBe(path);
  });
  it('removes an uncommitted upload on registration failure',async()=>{
    store.rpc.mockResolvedValueOnce({error:{code:'P0001',message:'Manual changed'}});
    store.remove.mockResolvedValueOnce({error:null});
    await expect(saveManual('org',params,pdf)).rejects.toThrow('Manual changed');
    expect(store.remove).toHaveBeenCalledWith([store.upload.mock.calls[0][0]]);
  });
  it('queries only the requested machine and handles legacy object names',async()=>{
    const legacy={...doc,path:'org/equipment/id--manual--old.pdf'};
    store.rpc.mockResolvedValueOnce({data:[legacy,doc]});
    expect(await listManuals('org','equipment')).toEqual([legacy,doc]);
    expect(store.rpc).toHaveBeenCalledWith('equipment_manuals',{p_org:'org',p_action:'list',p_params:{equipment:'equipment'}});
  });
  it('uses authenticated downloads and refuses missing objects',async()=>{
    store.download.mockResolvedValueOnce({data:pdf}).mockResolvedValueOnce({error:new Error('Access denied')});
    await downloadPdf(doc);
    expect(store.download).toHaveBeenCalledWith(doc.path);
    expect(store.save).toHaveBeenCalledWith(pdf,doc.name);
    await expect(downloadPdf(doc)).rejects.toThrow('download');
    expect(store.save).toHaveBeenCalledTimes(1);
  });
  it('keeps Drive references out of storage',async()=>{
    store.rpc.mockResolvedValueOnce({data:'doc'});
    await saveManual('org',{...params,driveId:'drive_file_01'});
    expect(store.upload).not.toHaveBeenCalled();
    expect(store.quota).not.toHaveBeenCalled();
  });
});
