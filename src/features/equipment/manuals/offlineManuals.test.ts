import { beforeEach, expect, it, vi } from 'vitest';
import { pinPdf, savedPdf, savedPdfs, unpinPdf } from './offlineManuals';
import type { Manual } from './manualFiles';

const records = vi.hoisted(()=>new Map<string,unknown>());
vi.mock('idb-keyval',()=>({
  get:async (k:string)=>records.get(k), set:async(k:string,v:unknown)=>{records.set(k,v);},
  del:async(k:string)=>{records.delete(k);},keys:async()=>[...records.keys()],
}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}));
vi.mock('@/lib/offlineKeys',()=>({offlineKey:()=>new Uint8Array(32)}));
const manual:Manual={id:'manual',name:'Confidential.pdf',path:'org/library/first.pdf',size:10,
  category:'manual',version:1,driveId:null};
const pdf=new Blob(['%PDF-bytes'],{type:'application/pdf'});

beforeEach(()=>{records.clear();});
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
it('retires a superseded or detached PDF at the next online check',async()=>{
  await pinPdf('a','org','ex14',manual,pdf);
  expect(await savedPdfs('a','org','ex14',[{...manual,path:'replacement.pdf'}])).toEqual([]);
  expect(records.size).toBe(0);
  await pinPdf('a','org','ex14',manual,pdf);
  expect(await savedPdfs('a','org','ex14',[])).toEqual([]);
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
