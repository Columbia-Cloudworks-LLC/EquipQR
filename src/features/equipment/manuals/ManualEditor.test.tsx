import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Document } from './libraryModel';
import { ManualEditor } from './ManualEditor';

const {rpc,download,saveFile} = vi.hoisted(()=>({rpc:vi.fn(),download:vi.fn(),saveFile:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc,storage:{from:()=>({download})}}}));
vi.mock('@/hooks/useFormatTimestamp',()=>({useFormatTimestamp:()=>({formatDate:(s:string)=>s})}));
vi.mock('@/utils/exportUtils',()=>({downloadBlob:saveFile}));
vi.mock('@/features/private-evidence/Preview',()=>({
  Preview:({ready}:{ready:()=>void})=><button onClick={ready}>Render first page</button>,
}));

const pdf = new Blob(['%PDF-1.7'],{type:'application/pdf'});
const machines = ['a','b','c'].map(id=>({id,name:'Excavator',make:'CAT',model:'320',serial:'EX-'+id,team:'North',teamId:'n'}));
function manual(version:number):Document {
  return {id:'doc',name:'Guide',category:'manual',driveId:'source',models:[],automatic:false,
    assignments:{a:false},revision:version,versions:[{version,path:version+'.pdf',created:'today',hash:null,size:8}]};
}
const box=(id:string)=>screen.getByLabelText(new RegExp('EX-'+id));
const click=(text:string)=>fireEvent.click(screen.getByText(text));
const save=()=>screen.getByRole('button',{name:/Save for/});
function edit() {
  const props={org:'org',machines,close:vi.fn(),setBusy:vi.fn()};
  const view=render(<ManualEditor {...props} doc={manual(1)} />);
  fireEvent.change(screen.getByLabelText('Search equipment'),{target:{value:'EX-'}});
  fireEvent.click(box('b'));
  return (version:number,extra:Partial<Document>={})=>view.rerender(
    <ManualEditor {...props} doc={{...manual(version),...extra}} />);
}
async function confirm(version=2) {
  click('Review new version');
  const check=await screen.findByText('I reviewed v'+version);
  expect(check).toBeDisabled();
  click('Render first page');
  expect(save()).toBeDisabled();
  fireEvent.click(check);
  expect(save()).toBeEnabled();
}

beforeEach(()=>{
  vi.clearAllMocks();
  download.mockResolvedValue({data:pdf});
  rpc.mockResolvedValue({data:'doc'});
});

it('keeps the filter and draft, includes live links and saves only the addition against the reviewed PDF',async()=>{
  const publish=edit();
  publish(2,{revision:3,assignments:{a:false,c:false}});
  expect(screen.getByRole('alert')).toHaveTextContent('Review v2 before saving');
  expect(save()).toBeDisabled();
  expect(screen.getByLabelText('New revision PDF')).toBeDisabled();
  fireEvent.click(save());
  expect(download).not.toHaveBeenCalled();
  await confirm();
  expect(download).toHaveBeenCalledExactlyOnceWith('2.pdf');
  expect(screen.getByLabelText('Search equipment')).toHaveValue('EX-');
  for (const id of ['a','b','c']) expect(box(id)).toBeChecked();
  expect(screen.getByText('3 selected')).toBeVisible();
  expect(rpc).not.toHaveBeenCalled();
  fireEvent.click(save());
  expect(rpc).toHaveBeenCalledExactlyOnceWith('equipment_manuals',{p_org:'org',p_action:'add_links',
    p_params:{id:'doc',expectedVersion:2,attach:['b'],expectedExclusions:[]}});
});

it('keeps unsaved removals and title changes across a PDF-only publication',async()=>{
  const publish=edit();
  fireEvent.click(box('a'));
  fireEvent.change(screen.getByLabelText('Manual title'),{target:{value:'Local guide'}});
  publish(2);
  await confirm();
  expect(box('a')).not.toBeChecked();
  expect(box('b')).toBeChecked();
  fireEvent.click(save());
  expect(rpc).toHaveBeenCalledWith('equipment_manuals',{p_org:'org',p_action:'edit',
    p_params:expect.objectContaining({name:'Local guide',revision:2,attach:['b'],detach:['a']})});
});

it.each([{name:'Other title'},{automatic:true,models:[{make:'CAT',model:'320'}]},{assignments:{a:false,b:true}}])(
  'does not authorize overwriting competing edits when reviewing a PDF (%j)',async change=>{
    const publish=edit();
    fireEvent.change(screen.getByLabelText('Manual title'),{target:{value:'Local guide'}});
    publish(2,{revision:3,...change});
    await confirm();
    fireEvent.click(save());
    expect(rpc).toHaveBeenCalledWith('equipment_manuals',{p_org:'org',p_action:'edit',
      p_params:expect.objectContaining({revision:1})});
  });

it('retains the original exclusion guard even after an explicit download and confirmation',async()=>{
  const publish=edit();
  publish(2,{revision:3,assignments:{a:false,b:true}});
  click('Review new version');
  fireEvent.click(await screen.findByText('Download PDF'));
  await waitFor(()=>expect(screen.getByText('I reviewed v2')).toBeEnabled());
  expect(saveFile).toHaveBeenCalledExactlyOnceWith(pdf,'Guide.pdf');
  expect(save()).toBeDisabled();
  click('I reviewed v2');
  fireEvent.click(save());
  expect(rpc).toHaveBeenCalledWith('equipment_manuals',{p_org:'org',p_action:'add_links',
    p_params:{id:'doc',expectedVersion:2,attach:['b'],expectedExclusions:[]}});
});

it('requires a fresh review after a failed read or a publication during a slow download',async()=>{
  const publish=edit();
  let finish!: (value:{data:Blob})=>void;
  const delayed=new Promise<{data:Blob}>(resolve=>{finish=resolve;});
  download.mockResolvedValueOnce({error:new Error('Unavailable')}).mockReturnValueOnce(delayed);
  publish(2);
  click('Review new version');
  expect(await screen.findByText(/Could not open the new PDF/)).toBeVisible();
  expect(save()).toBeDisabled();
  click('Review new version');
  publish(3);
  await act(async()=>{finish({data:pdf});});
  expect(screen.queryByText('Render first page')).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('Review v3');
  expect(save()).toBeDisabled();
  await confirm(3);
  expect(box('b')).toBeChecked();
  expect(download).toHaveBeenLastCalledWith('3.pdf');
  expect(rpc).not.toHaveBeenCalled();
});
