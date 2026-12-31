import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { chooseFiles } from '@/features/private-evidence/googlePicker';
import ManualLibrary from './ManualLibrary';

const rpc = vi.hoisted(()=>vi.fn());
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc}}));
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({user:{id:'owner'}})}));
vi.mock('@/hooks/useFormatTimestamp',()=>({useFormatTimestamp:()=>({formatDate:(s:string)=>s})}));
vi.mock('@/features/private-evidence/DriveFolder',()=>({DriveFolder:()=>null}));

vi.mock('@/features/private-evidence/googlePicker',()=>({
  pickerConfigured:true, loadPicker:vi.fn().mockResolvedValue(undefined), chooseFiles:vi.fn(),
}));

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
it('counts archived links and allows detaching without offering reattachment',async()=>{
  const released = {id:'old',name:'Retired excavator',serial:'RET-1'};
  rpc.mockResolvedValueOnce({data:{machines,documents:[{...manual,models:[],assignments:{old:false},released:[released]}]}});
  open();
  expect(await screen.findByText(/v1 · 1 machine/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Manage'));
  expect(screen.queryByText('Delete unused manual')).not.toBeInTheDocument();
  const archive=screen.getByLabelText(/Retired excavator/);
  expect(archive).toBeChecked();
  fireEvent.click(archive);
  fireEvent.click(screen.getByText('Save for 0 machines'));
  await waitFor(()=>expect(rpc).toHaveBeenCalledWith('equipment_manuals',expect.objectContaining({
    p_action:'edit',p_params:expect.objectContaining({attach:[],detach:['old']}),
  })));
});
it('preserves link mode and explains cancellation after the Google popup closes',async()=>{
  const picker = vi.mocked(chooseFiles);
  let cancel:()=>void = ()=>{};
  picker.mockImplementationOnce(()=>new Promise((_,reject)=>{
    cancel=()=>reject(new Error('Google Drive authorization cancelled or unavailable.'));
  }));
  open('a');
  fireEvent.click(await screen.findByText('Keep in Google Drive'));
  const link = 'https://drive.google.com/file/d/example_doc/view';
  fireEvent.change(screen.getByLabelText('Google Drive file link'),{target:{value:link}});
  fireEvent.click(screen.getByText('Google Drive'));
  fireEvent.click(await screen.findByText('Choose from Google Drive'));
  await waitFor(()=>expect(picker).toHaveBeenCalledWith(true,true,expect.any(Function)));
  await waitFor(()=>expect(screen.queryByRole('dialog',{name:'Manual library'})).not.toBeInTheDocument());
  cancel();
  expect(await screen.findByRole('alert')).toHaveTextContent('Google Drive authorization cancelled');
  expect(screen.getByLabelText('Google Drive file link')).toHaveValue(link);
  expect(screen.getByText('Choose from Google Drive')).toBeEnabled();
});
it('yields the dialog to Google Picker and resumes review with the selected file',async()=>{
  let selectFile:()=>void = ()=>{};
  vi.mocked(chooseFiles).mockImplementationOnce(()=>new Promise(resolve=>{
    selectFile=()=>resolve([{name:'Drive service manual.pdf',driveId:'drive-manual-123'}]);
  }));
  open('a');
  fireEvent.click(await screen.findByText('Keep in Google Drive'));
  fireEvent.click(screen.getByText('Google Drive'));
  fireEvent.click(await screen.findByText('Choose from Google Drive'));
  await waitFor(()=>expect(screen.queryByRole('dialog',{name:'Manual library'})).not.toBeInTheDocument());
  selectFile();
  expect(await screen.findByRole('dialog',{name:'Manual library'})).toBeVisible();
  expect(await screen.findByLabelText('Manual title')).toHaveValue('Drive service manual.pdf');
  expect(screen.getByText('Attach to 1 machine')).toBeEnabled();
  expect(rpc.mock.calls.every(([,args])=>args.p_action==='catalog')).toBe(true);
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
