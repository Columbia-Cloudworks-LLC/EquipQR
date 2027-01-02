import { beforeEach, expect, it, vi } from 'vitest';
import { opaqueHash, sealBytes, sealText } from '@/lib/offlineCipher';
import { refreshSavedPdfs, refreshPinnedPdfs, pinPdf, savedPdf, savedPdfs, unpinPdf } from './offlineManuals';
import { listManuals, readPdf, type Manual } from './manualFiles';

const records = vi.hoisted(()=>new Map<string,unknown>());
vi.mock('idb-keyval',()=>({
  get:async (k:string)=>records.get(k), set:async(k:string,v:unknown)=>{records.set(k,v);},
  update:async(k:string,fn:(value:unknown)=>unknown)=>{records.set(k,fn(records.get(k)));},
  del:async(k:string)=>{records.delete(k);},keys:async()=>[...records.keys()],
}));
vi.mock('./manualFiles',async importOriginal=>({
  ...await importOriginal<typeof import('./manualFiles')>(), readPdf:vi.fn(), listManuals:vi.fn(),
}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}));
vi.mock('@/lib/offlineKeys',()=>({offlineKey:()=>new Uint8Array(32)}));
const manual:Manual={id:'manual',name:'Confidential.pdf',path:'org/library/first.pdf',size:10,
  category:'manual',version:1,driveId:null};
const pdf=new Blob(['%PDF-bytes'],{type:'application/pdf'});

const revised={...manual,path:'org/library/second.pdf',version:2};
const nextPdf=new Blob(['%PDF-newer'],{type:'application/pdf'});
beforeEach(()=>{records.clear();vi.mocked(listManuals).mockReset();vi.mocked(readPdf).mockReset().mockResolvedValue(nextPdf);});
it('saves only an encrypted, account and machine scoped copy',async()=>{
  await pinPdf('a','org','ex14',manual,pdf);
  expect(JSON.stringify([...records])).not.toContain(manual.name);
  expect(JSON.stringify([...records])).not.toContain(manual.path);
  expect(await savedPdfs('b','org','ex14')).toEqual([]);
  expect(await savedPdfs('a','elsewhere','ex14')).toEqual([]);
  expect(await savedPdfs('a','org','ex15')).toEqual([]);
  expect(await savedPdfs('a','org','ex14')).toEqual([manual]);
  expect(await (await savedPdf('a','org','ex14',manual)).text()).toBe('%PDF-bytes');
  await unpinPdf('a','org','ex14',manual.id);
  expect(records.size).toBe(0);
});
it('replaces the encrypted PDF without extending the original expiry or downloading unchanged bytes',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(1000);
  try {
    await pinPdf('a','org','ex14',manual,pdf);
    clock.mockReturnValue(1000+6*86400000);
    expect(await refreshSavedPdfs('a','org','ex14',[revised],new AbortController().signal)).toEqual([revised]);
    expect(await refreshSavedPdfs('a','org','ex14',[revised],new AbortController().signal)).toEqual([revised]);
    expect(readPdf).toHaveBeenCalledTimes(1);
    expect(await (await savedPdf('a','org','ex14',revised)).text()).toBe('%PDF-newer');
    await expect(savedPdf('a','org','ex14',manual)).rejects.toThrow('Reconnect');
    expect(JSON.stringify([...records])).not.toContain(revised.path);
    clock.mockReturnValue(1000+7*86400000);
    expect(await savedPdfs('a','org','ex14')).toEqual([]);
  } finally {clock.mockRestore();}
});
it('keeps the prior offline PDF through a failed download, retries and removes detached copies',async()=>{
  await pinPdf('a','org','ex14',manual,pdf);
  vi.mocked(readPdf).mockRejectedValueOnce(new Error('Network lost'));
  expect(await refreshSavedPdfs('a','org','ex14',[revised],new AbortController().signal)).toEqual([manual]);
  expect(await (await savedPdf('a','org','ex14',manual)).text()).toBe('%PDF-bytes');
  expect(await refreshSavedPdfs('a','org','ex14',[revised],new AbortController().signal)).toEqual([revised]);
  expect(await savedPdfs('a','org','ex14',[])).toEqual([]);
  expect(records.size).toBe(0);
});
it('does not recreate an offline copy removed during the download',async()=>{
  await pinPdf('a','org','ex14',manual,pdf);
  vi.mocked(readPdf).mockImplementationOnce(async()=>{
    await unpinPdf('a','org','ex14',manual.id);
    return nextPdf;
  });
  expect(await refreshSavedPdfs('a','org','ex14',[revised],new AbortController().signal)).toEqual([]);
  expect(records.size).toBe(0);
});
it('expires on the device after seven days and never saves Drive links',async()=>{
  await expect(pinPdf('a','org','ex14',{...manual,path:null,driveId:'drive'},pdf)).rejects.toThrow();
  await pinPdf('a','org','ex14',manual,pdf);
  const now=Date.now();
  const clock=vi.spyOn(Date,'now').mockReturnValue(now+7*86400000);
  try {
    await expect(savedPdf('a','org','ex14',manual)).rejects.toThrow('Reconnect');
    expect(await savedPdfs('a','org','ex14')).toEqual([]);
    expect(records.size).toBe(0);
  } finally {clock.mockRestore();}
});

it('checks only the active shop and user, once per pinned machine, and survives a failed list',async()=>{
  const second={...manual,id:'second',path:'org/library/another.pdf'};
  await pinPdf('a','org','ex14',manual,pdf);
  await pinPdf('a','org','ex14',second,pdf);
  await pinPdf('b','org','ex15',manual,pdf);
  await pinPdf('a','other','ex16',manual,pdf);
  const refresh=()=>refreshPinnedPdfs('a','org',[],new AbortController().signal);
  vi.mocked(listManuals).mockRejectedValueOnce(new Error('Lost connection')).mockResolvedValue([revised,second]);
  await refresh();
  expect(await savedPdfs('a','org','ex14')).toEqual([manual,second]);
  await refresh();
  expect(listManuals).toHaveBeenCalledTimes(2);
  expect(listManuals).toHaveBeenCalledWith('org','ex14');
  expect(readPdf).toHaveBeenCalledTimes(1);
  expect(await (await savedPdf('a','org','ex14',revised)).text()).toBe('%PDF-newer');
  expect(await savedPdfs('b','org','ex15')).toEqual([manual]);
  expect(await savedPdfs('a','other','ex16')).toEqual([manual]);
  vi.mocked(listManuals).mockResolvedValue([]);
  await refresh();
  expect(await savedPdfs('a','org','ex14')).toEqual([]);
});

it('refreshes legacy encrypted pins using the equipment already saved in this shop',async()=>{
  const address='equipqr:manuals:a:org:'+opaqueHash('ex14')+'-'+opaqueHash(manual.id);
  records.set(address,{
    info:sealText('a',address,JSON.stringify({...manual,expires:Date.now()+60000})),
    pdf:sealBytes('a',address,new TextEncoder().encode('%PDF-bytes')),
  });
  expect(await (await savedPdf('a','org','ex14',manual)).text()).toBe('%PDF-bytes');
  vi.mocked(listManuals).mockResolvedValue([revised]);
  await refreshPinnedPdfs('a','org',[{id:'ex14'}],new AbortController().signal);
  expect(await (await savedPdf('a','org','ex14',revised)).text()).toBe('%PDF-newer');
});

it('does not overwrite a newer pin or commit a cancelled background refresh',async()=>{
  const controller=new AbortController();
  await pinPdf('a','org','ex14',manual,pdf);
  vi.mocked(listManuals).mockResolvedValue([revised]);
  vi.mocked(readPdf).mockImplementationOnce(async()=>{
    controller.abort();
    return nextPdf;
  });
  await refreshPinnedPdfs('a','org',[],controller.signal);
  expect(await savedPdfs('a','org','ex14')).toEqual([manual]);
  const latest={...manual,path:'org/library/latest.pdf',version:3};
  vi.mocked(readPdf).mockImplementationOnce(async()=>{
    await pinPdf('a','org','ex14',latest,new Blob(['%PDF-final']));
    return nextPdf;
  });
  expect(await refreshSavedPdfs('a','org','ex14',[revised],new AbortController().signal)).toEqual([latest]);
  expect(await (await savedPdf('a','org','ex14',latest)).text()).toBe('%PDF-final');
});

it('returns retained metadata without fetching PDF bytes or dropping other pins during a partial update',async()=>{
  const second={...manual,id:'second',path:'org/library/another.pdf'};
  await pinPdf('a','org','ex14',manual,pdf);
  await pinPdf('a','org','ex14',second,pdf);
  expect(await savedPdfs('a','org','ex14',[revised,second])).toEqual([manual,second]);
  expect(readPdf).not.toHaveBeenCalled();
  await refreshSavedPdfs('a','org','ex14',[revised],new AbortController().signal);
  expect(await savedPdfs('a','org','ex14')).toEqual([revised,second]);
});

it('downloads one new revision for 300 independently authorized pins, including a competing open dialog',async()=>{
  const machines=Array.from({length:300},(_,i)=>'pump-'+i);
  for(const id of machines)await pinPdf('a','org',id,manual,pdf);
  vi.mocked(listManuals).mockResolvedValue([revised]);
  const signal=new AbortController().signal;
  await Promise.all([refreshPinnedPdfs('a','org',[],signal),
    refreshSavedPdfs('a','org',machines[10],[revised],signal),
    refreshSavedPdfs('a','org',machines[11],[revised],signal)]);
  expect(listManuals).toHaveBeenCalledTimes(300);
  expect(readPdf).toHaveBeenCalledTimes(1);
  for(const id of machines)expect(await (await savedPdf('a','org',id,revised)).text()).toBe('%PDF-newer');
  await unpinPdf('a','org',machines[0],manual.id);
  expect(await (await savedPdf('a','org',machines[1],revised)).text()).toBe('%PDF-newer');
},15000);

it('only reuses an unexpired, same-account and same-shop revision',async()=>{
  await pinPdf('a','org','old',revised,nextPdf);
  const now=vi.spyOn(Date,'now').mockReturnValue(Date.now()+8*86400000);
  try {
    await pinPdf('b','org','other',revised,nextPdf);
    await pinPdf('a','elsewhere','other',revised,nextPdf);
    await pinPdf('a','org','current',manual,pdf);
    await refreshSavedPdfs('a','org','current',[revised],new AbortController().signal);
    expect(readPdf).toHaveBeenCalledTimes(1);
    expect(await (await savedPdf('a','org','current',revised)).text()).toBe('%PDF-newer');
  } finally {now.mockRestore();}
});

it('coalesces new saves but never uses a peer as permission to save another machine',async()=>{
  vi.mocked(listManuals).mockResolvedValue([revised]);
  await Promise.all(['one','two'].map(id=>pinPdf('a','org',id,revised)));
  expect(readPdf).toHaveBeenCalledTimes(1);
  expect(listManuals).toHaveBeenCalledTimes(2);
  vi.mocked(listManuals).mockResolvedValue([]);
  await expect(pinPdf('a','org','denied',revised)).rejects.toThrow('Manual changed');
  expect(await savedPdfs('a','org','denied')).toEqual([]);
  await unpinPdf('a','org','one',manual.id);
  expect(await (await savedPdf('a','org','two',revised)).text()).toBe('%PDF-newer');
});

it('limits a failed download to one attempt per sweep and retries on the next check',async()=>{
  await pinPdf('a','org','one',manual,pdf);
  await pinPdf('a','org','two',manual,pdf);
  vi.mocked(listManuals).mockResolvedValue([revised]);
  vi.mocked(readPdf).mockRejectedValueOnce(new Error('Interrupted'));
  const refresh=()=>refreshPinnedPdfs('a','org',[],new AbortController().signal);
  await refresh();
  expect(readPdf).toHaveBeenCalledTimes(1);
  for(const id of ['one','two'])expect(await savedPdfs('a','org',id)).toEqual([manual]);
  await refresh();
  expect(readPdf).toHaveBeenCalledTimes(2);
  for(const id of ['one','two'])expect(await savedPdfs('a','org',id)).toEqual([revised]);
});
