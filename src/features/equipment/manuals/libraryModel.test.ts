import { expect, it, vi } from 'vitest';
import { assigned, sourceMatch, suggested, suggestMachines, type Document } from './libraryModel';
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}));
const machine={id:'one',make:'CAT',model:'320',name:'Loader',team:'North',teamId:'north',serial:'EX-014'};
const machines=[machine,{...machine,id:'two',serial:'EX-015'},{...machine,id:'three',make:'Other',serial:'EX-016'}];
const doc:Document={
  id:'file',name:'Operator',category:'manual',revision:1,driveId:'drive_file_01',
  models:[{make:'cat',model:'320'}],automatic:false,assignments:{},
  versions:[{version:1,path:'path',hash:'hash',size:10,created:'today'}],
};
it('suggests exact models, gives priority to serials and rejects ambiguous names',()=>{
  expect(suggestMachines({name:'CAT 320.pdf'},machines)).toEqual(['one','two']);
  expect(suggestMachines({name:'CAT 3200.pdf'},machines)).toEqual([]);
  expect(suggestMachines({name:'320.pdf'},machines)).toEqual([]);
  expect(suggestMachines({name:'scan.pdf',text:'CAT 320 EX-015'},machines)).toEqual(['two']);
});
it('keeps review suggestions separate from automatic coverage and exclusions',()=>{
  expect(suggested(doc,machine)).toBe(true);
  expect(assigned(doc,machine)).toBe(false);
  expect(assigned({...doc,automatic:true},machine)).toBe(true);
  expect(assigned({...doc,automatic:true,assignments:{one:true}},machine)).toBe(false);
  expect(suggested({...doc,assignments:{one:true}},machine)).toBe(false);
});
it('reuses a renamed copy and stages changes to its Drive source for publication',()=>{
  expect(sourceMatch({name:'renamed',hash:'hash'},[doc])).toEqual({duplicate:doc});
  expect(sourceMatch({name:'next',driveId:'drive_file_01',hash:'new'},[doc])).toEqual({publish:doc});
});
