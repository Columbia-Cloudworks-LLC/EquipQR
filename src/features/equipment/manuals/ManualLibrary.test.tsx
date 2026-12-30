import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import ManualLibrary from './ManualLibrary';

const rpc = vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:'owner'}})}));
vi.mock('@/hooks/useFormatTimestamp',()=>({useFormatTimestamp:()=>({formatDate:(s:string)=>s})}));
vi.mock('@/features/private-evidence/DriveFolder',()=>({DriveFolder:()=>null}));

const machine={id:'a',name:'Excavator',make:'CAT',model:'320',serial:'EX-014',team:'North',teamId:'n'};
const machines=[machine,{...machine,id:'b',name:'Digger',serial:'EX-015'}];
const manual={id:'doc',name:'Service',driveId:'manual_source',category:'manual',models:[{make:'CAT',model:'320'}],
  assignments:{a:false},automatic:false,revision:1,versions:[{path:'original.pdf',version:1,created:'today',hash:'old',size:7}]};
const item={id:'manual_source',name:'Service.pdf',hash:'new',mime:'application/pdf',size:8,path:'',parent:'folder'};
beforeEach(()=>{
  rpc.mockReset();
  rpc.mockImplementation(async (_,params)=>({data:params.p_action==='catalog'?{documents:[manual],machines}:
    params.p_action==='inbox'?{folder:'manual_folder',items:[item,{...item,id:'different_id',name:'CAT 320.pdf',hash:'other'}]}:'ok'}));
});
function open(equipment?:string) {
  render(<QueryClientProvider client={new QueryClient()}>
    <ManualLibrary org="org" equipment={equipment} onClose={()=>{}} />
  </QueryClientProvider>);
}
it('keeps future matches in review until the admin explicitly enables automatic assignment',async()=>{
  open();
  expect(await screen.findByText('1 suggested match')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Manage'));
  const auto=screen.getByLabelText(/Automatically assign/);
  expect(auto).not.toBeChecked();
  expect(screen.getByText('1 selected')).toBeInTheDocument();
  fireEvent.click(auto);
  expect(screen.getByText('2 selected')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Save for 2 machines'));
  await waitFor(()=>expect(rpc).toHaveBeenCalledWith('equipment_manuals',expect.objectContaining({
    p_action:'edit',p_params:expect.objectContaining({automatic:true,models:manual.models,attach:[],detach:[]}),
  })));
});
it('attaches a library copy directly to another machine without uploading',async()=>{
  open('b');
  fireEvent.click(await screen.findByRole('button',{name:'Library'}));
  fireEvent.click(screen.getByText('Attach here'));
  await waitFor(()=>expect(rpc).toHaveBeenCalledWith('equipment_manuals',{
    p_org:'org',p_action:'assign',p_params:{id:'doc',attach:['b']},
  }));
});
it('suggests folder matches across the shop and excludes revisions from bulk selection',async()=>{
  open('a');
  fireEvent.click(await screen.findByText('Drive folder'));
  fireEvent.click(await screen.findByText('Review 2 files'));
  fireEvent.click(screen.getByText('Select matches'));
  expect(screen.getByLabelText('Service.pdf')).not.toBeChecked();
  expect(screen.getByLabelText('CAT 320.pdf')).toBeChecked();
  expect(screen.getByText('Review 2 machines')).toBeInTheDocument();
  expect(screen.getByText('Save selection (1)')).toBeInTheDocument();
  expect(rpc.mock.calls.every(([,arg])=>['catalog','inbox'].includes(arg.p_action))).toBe(true);
});
