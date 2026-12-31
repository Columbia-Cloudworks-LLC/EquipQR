import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { chooseFiles } from '@/features/private-evidence/googlePicker';
import ManualLibrary from './ManualLibrary';

const { rpc, from } = vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn()}));
const store = vi.hoisted(()=>({upload:vi.fn(),remove:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc,from,storage:{from:()=>store}}}));
vi.mock('@/utils/storageQuota',()=>({validateStorageQuota:vi.fn()}));
vi.mock('@/features/private-evidence/sources',()=>({
  fromDrive:async()=>new File(['%PDF-1.7'],'Service.pdf',{type:'application/pdf'}),
}));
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
const fleet = {
  select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),is:vi.fn().mockReturnThis(),
  order:vi.fn().mockReturnThis(),limit:vi.fn(),
};
beforeEach(()=>{
  from.mockReturnValue(fleet);
  fleet.limit.mockReset().mockResolvedValue({count:2,data:[{id:'b',updated_at:'today'}]});
  store.upload.mockReset().mockResolvedValue({error:null});
  store.remove.mockReset().mockResolvedValue({error:null});
  rpc.mockReset();
  rpc.mockImplementation(async (_,params)=>({data:params.p_action==='catalog'?{documents:[manual],machines}:
    params.p_action==='inbox'?{folder:'manual_folder',items:[item,{...item,id:'different_id',name:'CAT 320.pdf',hash:'other'}]}:'ok'}));
});
function open(equipment?:string) {
  return render(<QueryClientProvider client={new QueryClient()}>
    <ManualLibrary org="org" equipment={equipment} onClose={()=>{}} />
  </QueryClientProvider>);
}
const catalogCalls=()=>rpc.mock.calls.filter(([,p])=>p.p_action==='catalog');
const tick=(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms);});

it('refreshes review suggestions in place when another user adds a machine',async()=>{
  vi.useFakeTimers();
  try {
    fleet.limit.mockResolvedValue({count:1,data:[{id:'a',updated_at:'today'}]});
    rpc.mockResolvedValueOnce({data:{documents:[manual],machines:[machine]}});
    const view=open();
    await tick(50);
    fireEvent.change(screen.getByLabelText('Search manual library'),{target:{value:'CAT'}});
    fireEvent.click(screen.getByLabelText('Needs assignment review'));
    expect(screen.getByText('No matching manuals.')).toBeInTheDocument();
    await tick(5000);
    expect(catalogCalls()).toHaveLength(1);
    fleet.limit.mockResolvedValue({count:2,data:[{id:'b',updated_at:'today'}]});
    await tick(5100);
    expect(screen.getByText('1 suggested match')).toBeInTheDocument();
    expect(screen.getByLabelText('Needs assignment review')).toBeChecked();
    expect(screen.getByLabelText('Search manual library')).toHaveValue('CAT');
    expect(from).toHaveBeenCalledWith('equipment');
    expect(fleet.eq).toHaveBeenCalledWith('organization_id','org');
    expect(fleet.is).toHaveBeenCalledWith('service_released_at',null);
    await tick(5000);
    expect(catalogCalls()).toHaveLength(2);
    view.unmount();
    const calls=fleet.limit.mock.calls.length;
    await tick(10000);
    expect(fleet.limit).toHaveBeenCalledTimes(calls);
  } finally {vi.useRealTimers();}
});
it('updates matches after a model correction without resetting the current edit',async()=>{
  vi.useFakeTimers();
  try {
    rpc.mockResolvedValueOnce({data:{documents:[manual],machines:[machine,{...machines[1],model:'321'}]}});
    open();
    await tick(50);
    fireEvent.click(screen.getByText('Manage'));
    const title=screen.getByLabelText('Manual title');
    fireEvent.change(title,{target:{value:'Draft title'}});
    expect(screen.queryByText(/suggested matches/)).not.toBeInTheDocument();
    fleet.limit.mockResolvedValue({count:2,data:[{id:'b',updated_at:'later'}]});
    await tick(5100);
    expect(screen.getByText('Select 1 suggested matches')).toBeVisible();
    expect(screen.getByLabelText('Manual title')).toHaveValue('Draft title');
    expect(screen.getByLabelText(/Automatically assign/)).not.toBeChecked();
    expect(catalogCalls()).toHaveLength(2);
  } finally {vi.useRealTimers();}
});
it('keeps the draft mounted through a failed background refresh and retry',async()=>{
  vi.useFakeTimers();
  try {
    open();
    await tick(50);
    fireEvent.click(screen.getByText('Manage'));
    const title=screen.getByLabelText('Manual title');
    fireEvent.change(title,{target:{value:'Unsaved edit'}});
    fireEvent.click(screen.getByLabelText(/Automatically assign/));
    let fail=true;
    rpc.mockImplementation(async (_,p)=>{
      if (p.p_action==='inbox') return {data:{folder:'manual_folder',items:[]}};
      if (fail) {fail=false;return {error:{code:'503'}};}
      return {data:{documents:[manual],machines}};
    });
    fleet.limit.mockResolvedValue({count:2,data:[{id:'b',updated_at:'later'}]});
    await tick(5100);
    expect(title).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to refresh the library');
    fireEvent.click(screen.getByRole('button',{name:'Retry'}));
    await tick(50);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Manual title')).toHaveValue('Unsaved edit');
    expect(screen.getByLabelText(/Automatically assign/)).toBeChecked();
    expect(catalogCalls()).toHaveLength(3);
  } finally {vi.useRealTimers();}
});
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
  expect(await screen.findByText('2 PDFs · 0 up to date')).toBeVisible();
  fireEvent.click(await screen.findByText('Review 2 files'));
  fireEvent.click(screen.getByText('Select matches'));
  expect(screen.getByLabelText('Service.pdf')).not.toBeChecked();
  expect(screen.getByLabelText('CAT 320.pdf')).toBeChecked();
  expect(screen.getByText('Review 2 machines')).toBeInTheDocument();
  expect(screen.getByText('Save selection (1)')).toBeInTheDocument();
  expect(rpc.mock.calls.every(([,arg])=>['catalog','inbox'].includes(arg.p_action))).toBe(true);
});

const alreadyApproved='Already approved by another admin';
const duplicateError='PDF already saved. Refresh and use the library copy.';
const changedError='Manual changed. Refresh the library and review again.';
const approvedManual={...manual,revision:2,versions:[{...manual.versions[0],version:2,hash:item.hash},...manual.versions]};

async function reviewRace({publish=false,items=[item],after=[approvedManual],error=publish?changedError:duplicateError,
  failRefresh=false,added=-1}={}) {
  let submitted=false;
  rpc.mockImplementation(async (_,p)=>{
    if (p.p_action==='inbox') return {data:{folder:'manual_folder',items}};
    if (p.p_action==='catalog') {
      if (submitted && failRefresh) return {error:{code:'503'}};
      return {data:{machines,documents:submitted?after:publish?[manual]:[]}};
    }
    if (p.p_action==='assign') return {data:'doc'};
    submitted=true;
    if (added>=0 && p.p_action==='create' && p.p_params.mergeAssignments) return {data:{alreadyApproved:manual.id,added}};
    if (p.p_params.driveId==='saved_source') return {data:'other'};
    return {error:{code:'P0001',message:p.p_params.driveId==='failed_source'?'Manual unavailable':error}};
  });
  open();
  fireEvent.click(await screen.findByText('Drive folder'));
  fireEvent.click(await screen.findByText(items.length===1?'Review 1 file':'Review '+items.length+' files'));
}

it.each([false,true])('finishes a competing Drive approval without retrying (revision %s)',async publish=>{
  await reviewRace({publish});
  const dialog=screen.getByRole('dialog');
  const action=publish?'Publish to 1 machine':'Save to library';
  fireEvent.click(screen.getByText(action));
  expect(await screen.findByText(alreadyApproved)).toHaveAttribute('role','status');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByText(/retry|0 saved|Cancel/i)).not.toBeInTheDocument();
  expect(screen.queryByText(action)).not.toBeInTheDocument();
  expect(store.remove).toHaveBeenCalledWith([store.upload.mock.calls[0][0]]);
  expect(catalogCalls()).toHaveLength(2);
  fireEvent.click(screen.getByText('Done'));
  expect(await screen.findByText('Review 0 files')).toBeDisabled();
  expect(screen.getByText('1 PDF · 1 up to date')).toBeVisible();
  expect(screen.getByRole('dialog')).toBe(dialog);
  expect(store.upload).toHaveBeenCalledTimes(1);
  expect(rpc.mock.calls.filter(([,p])=>p.p_action===(publish?'publish':'create'))).toHaveLength(1);
});
it.each([
  {reason:'only a historical match',after:[{...approvedManual,versions:[{...approvedManual.versions[0],hash:'different'},approvedManual.versions[0]]}]},
  {reason:'the same bytes on another Drive file',after:[{...approvedManual,driveId:'other'}]},
  {reason:'a deleted and recreated manual',after:[{...approvedManual,id:'replacement'}]},
  {reason:'an unrelated save error',error:'Manual unavailable'},
  {reason:'a failed catalog refresh',failRefresh:true},
])('keeps the original review actionable for $reason',async options=>{
  await reviewRace({publish:true,...options});
  fireEvent.click(screen.getByText('Publish to 1 machine'));
  expect(await screen.findByText(options.error ?? changedError)).toBeVisible();
  expect(screen.queryByText(alreadyApproved)).not.toBeInTheDocument();
  expect(screen.getByText('Publish to 1 machine')).toBeEnabled();
  expect(screen.getByText('Cancel')).toBeVisible();
});
it('finishes when the approved manual already covers the selected machines',async()=>{
  await reviewRace({items:[{...item,name:'CAT 320.pdf'}],after:[{...approvedManual,automatic:true}]});
  fireEvent.click(screen.getByText('Attach to 2 machines'));
  expect(await screen.findByText(alreadyApproved)).toBeVisible();
  expect(screen.getByText('Done')).toBeEnabled();
  expect(screen.queryByText(/Attach to|retry/i)).not.toBeInTheDocument();
  expect(rpc.mock.calls.some(([,p])=>p.p_action==='assign')).toBe(false);
});
it.each([0,1,2])('finishes a competing Drive approval with %i new links in one submit',async added=>{
  const merged={...approvedManual,assignments:{a:false,b:false}};
  await reviewRace({items:[{...item,name:'CAT 320.pdf'}],added,after:[merged]});
  fireEvent.click(screen.getByText('Attach to 2 machines'));
  expect(await screen.findByText(alreadyApproved)).toBeVisible();
  if (added) expect(screen.getByText('Attached to '+added+(added===1?' machine':' machines')+' on the existing copy.')).toBeVisible();
  expect(screen.queryByRole('button',{name:/Attach to/})).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(rpc).toHaveBeenCalledWith('equipment_manuals',{p_org:'org',p_action:'create',
    p_params:expect.objectContaining({mergeAssignments:true,driveId:item.id,hash:item.hash,attach:['a','b']})});
  expect(rpc.mock.calls.filter(([,p])=>['assign','create','publish'].includes(p.p_action))).toHaveLength(1);
  expect(store.upload).toHaveBeenCalledTimes(1);
  expect(store.remove).toHaveBeenCalledWith([store.upload.mock.calls[0][0]]);
  fireEvent.click(screen.getByText('Done'));
  expect(await screen.findByText('Review 0 files')).toBeDisabled();
  fireEvent.click(screen.getByText('Library'));
  expect(await screen.findByText(/v2 · 2 machines/)).toBeVisible();
});
it('keeps unconfirmed links actionable if the merge is rejected',async()=>{
  await reviewRace({items:[{...item,name:'CAT 320.pdf'}]});
  fireEvent.click(screen.getByText('Attach to 2 machines'));
  expect(await screen.findByRole('alert')).toHaveTextContent(duplicateError);
  expect(screen.queryByText(alreadyApproved)).not.toBeInTheDocument();
  expect(screen.queryByText('Done')).not.toBeInTheDocument();
  expect(screen.getByText('Attach to 2 machines')).toBeEnabled();
});
it('separates successful, already approved and failed rows in a batch',async()=>{
  const saved={...item,id:'saved_source',hash:'two',name:'Other.pdf'};
  const failed={...item,id:'failed_source',hash:'three',name:'Missing.pdf'};
  await reviewRace({items:[item,saved,failed]});
  for (const input of [item,saved,failed]) fireEvent.click(screen.getByLabelText(input.name));
  fireEvent.click(screen.getByText('Save selection (3)'));
  expect(await screen.findByText(alreadyApproved)).toBeVisible();
  expect(screen.getByText(/1 saved · 1 already approved/)).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('Manual unavailable');
  expect(screen.getByLabelText(item.name)).toBeDisabled();
  expect(screen.getByLabelText(saved.name)).toBeDisabled();
  expect(screen.getByLabelText(failed.name)).toBeChecked();
  expect(screen.getByText('Save selection (1)')).toBeEnabled();
});

it.each([true,false])('refreshes the open machine count after a peer assignment (folder connected %s)',async connected=>{
  vi.useFakeTimers();
  try {
    let linked=false;
    const folder=connected?'manual_folder':undefined;
    rpc.mockImplementation(async (_,p)=>{
      const catalogStamp=linked?'both':'first';
      const copy=linked ? {...manual,revision:2,assignments:{a:false,b:false}} : manual;
      return {data:p.p_action==='catalog'?{catalogStamp,machines,documents:[copy]}:{folder,catalogStamp}};
    });
    const view=open();
    await tick(60);
    const dialog=screen.getByRole('dialog');
    const search=screen.getByLabelText('Search manual library');
    fireEvent.change(search,{target:{value:'Service'}});
    expect(screen.getByText(/v1 · 1 machine$/)).toBeVisible();
    await tick(5100);
    expect(catalogCalls()).toHaveLength(1);
    linked=true;
    await tick(5100);
    expect(screen.getByText(/v1 · 2 machines/)).toBeVisible();
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(search).toHaveValue('Service');
    await tick(10200);
    expect(catalogCalls()).toHaveLength(2);
    expect(rpc.mock.calls.every(([,p])=>p.p_action==='catalog' || (p.p_action==='inbox' && p.p_params.statusOnly))).toBe(true);
    view.unmount();
  } finally {vi.useRealTimers();}
});

it('updates an open Drive review count after another admin approves, without rescanning Drive',async()=>{
  vi.useFakeTimers();
  try {
    let current=manual;
    let candidates=[item];
    rpc.mockImplementation(async (_,params)=>({data:params.p_action==='catalog'?{documents:[current],machines}:
      {folder:'manual_folder',name:'Service manuals',items:candidates}}));
    const view=open();
    await tick(60);
    fireEvent.click(screen.getByText('Drive folder'));
    await tick(60);
    expect(screen.getByText('Review 1 file')).toBeEnabled();
    const dialog=screen.getByRole('dialog');
    current={...manual,revision:2,versions:[{...manual.versions[0],version:2,hash:item.hash}]};
    await tick(5100);
    expect(screen.getByText('1 PDF · 1 up to date')).toBeVisible();
    expect(screen.getByText('Review 0 files')).toBeDisabled();
    expect(screen.getByRole('dialog')).toBe(dialog);
    const before=catalogCalls().length;
    await tick(10500);
    expect(catalogCalls()).toHaveLength(before);
    candidates=[{...item,hash:'third'}];
    await tick(5100);
    expect(screen.getByText('Review 1 file')).toBeEnabled();
    expect(rpc.mock.calls.every(([,p])=>['catalog','inbox'].includes(p.p_action))).toBe(true);
    view.unmount();
    const final=rpc.mock.calls.length;
    await tick(10000);
    expect(rpc).toHaveBeenCalledTimes(final);
  } finally {vi.useRealTimers();}
});

it('brings back a single PDF for review when another admin deletes the last matching copy',async()=>{
  vi.useFakeTimers();
  try {
    const copy={...manual,versions:[{...manual.versions[0],hash:item.hash}]};
    let documents=[copy];
    let catalogStamp='saved';
    rpc.mockImplementation(async (_,p)=>({data:p.p_action==='catalog' ? {catalogStamp,documents,machines} :
      {folder:'manual_folder',items:[item],catalogStamp}}));
    const view=open();
    await tick(60);
    fireEvent.click(screen.getByText('Drive folder'));
    await tick(60);
    const dialog=screen.getByRole('dialog');
    expect(screen.getByText('1 PDF · 1 up to date')).toBeVisible();
    expect(screen.getByText('Review 0 files')).toBeDisabled();
    await tick(10500);
    expect(catalogCalls()).toHaveLength(1);

    documents=[];
    catalogStamp='0';
    await tick(5100);
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(screen.getByText('1 PDF · 0 up to date')).toBeVisible();
    expect(screen.getByText('Review 1 file')).toBeEnabled();
    await tick(10500);
    expect(catalogCalls()).toHaveLength(2);

    documents=[{...copy,id:'new-copy'}];
    catalogStamp='replaced';
    await tick(5100);
    expect(screen.getByText('1 PDF · 1 up to date')).toBeVisible();
    expect(screen.getByText('Review 0 files')).toBeDisabled();
    expect(catalogCalls()).toHaveLength(3);
    expect(rpc.mock.calls.every(([,p])=>['catalog','inbox'].includes(p.p_action))).toBe(true);
    view.unmount();
  } finally {vi.useRealTimers();}
});

it('retries a failed deletion refresh and leaves an active review alone',async()=>{
  vi.useFakeTimers();
  try {
    let deleted=false;
    let fail=true;
    rpc.mockImplementation(async (_,p)=>{
      const catalogStamp=deleted?'new':'old';
      if (p.p_action==='inbox') return {data:{catalogStamp,folder:'manual_folder',items:[{...item,hash:'old'}]}};
      if (deleted && fail) {fail=false;return {error:{code:'503'}};}
      return {data:{catalogStamp,documents:deleted?[]:[manual],machines}};
    });
    const view=open();
    await tick(60);
    fireEvent.click(screen.getByText('Drive folder'));
    await tick(60);
    deleted=true;
    await tick(5100);
    expect(screen.getByRole('alert')).toHaveTextContent('Unable to refresh the library');
    await tick(5100);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Review 1 file'));
    const title=screen.getByLabelText('Manual title');
    fireEvent.change(title,{target:{value:'Keep my draft'}});
    const before=rpc.mock.calls.length;
    deleted=false;
    await tick(10500);
    expect(rpc).toHaveBeenCalledTimes(before);
    expect(title).toHaveValue('Keep my draft');
    view.unmount();
  } finally {vi.useRealTimers();}
});

it('marks only the missing shop copy and updates the open library, editor and folder without rescanning',async()=>{
  vi.useFakeTimers();
  try {
    const other = {...manual,id:'other',name:'Another manual',driveId:'other_source'};
    const documents = [manual,other];
    let missing:string[]=[];
    rpc.mockImplementation(async (_,p)=>({data:p.p_action==='catalog' ? {documents,machines} :
      {folder:'manual_folder',items:[],missing}}));
    const view=open();
    await tick(80);
    expect(screen.queryByText('Source missing')).not.toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('equipment_manuals',{
      p_org:'org',p_action:'inbox',p_params:{statusOnly:true},
    });
    missing=['doc'];
    await tick(5100);
    expect(screen.getByText('Source missing').parentElement).toHaveTextContent('Service');
    expect(screen.getByText('Source missing').parentElement).toHaveTextContent('v1 · 1 machine');
    expect(catalogCalls()).toHaveLength(1);
    fireEvent.click(screen.getAllByText('Manage')[0]);
    const title=screen.getByLabelText('Manual title');
    fireEvent.change(title,{target:{value:'Keep this draft'}});
    expect(screen.getByRole('status')).toHaveTextContent('Approved copies stay available');
    missing=[];
    await tick(5100);
    expect(screen.queryByText('Source missing')).not.toBeInTheDocument();
    expect(title).toHaveValue('Keep this draft');
    fireEvent.click(screen.getByText('Back to library'));
    fireEvent.click(screen.getByText('Drive folder'));
    await tick(80);
    missing=['doc','other'];
    await tick(5100);
    expect(screen.getByText('0 PDFs · 0 up to date')).toBeVisible();
    const notice=screen.getByRole('status');
    expect(notice).toHaveTextContent('Source missing');
    expect(notice).toHaveTextContent('Service');
    expect(notice).toHaveTextContent('Another manual');
    expect(screen.getByText('Review 0 files')).toBeDisabled();
    missing=[];
    await tick(5100);
    expect(screen.queryByText('Source missing')).not.toBeInTheDocument();
    expect(rpc.mock.calls.every(([,p])=>['catalog','inbox'].includes(p.p_action))).toBe(true);
    view.unmount();
    const count=rpc.mock.calls.length;
    await tick(5100);
    expect(rpc).toHaveBeenCalledTimes(count);
  } finally {vi.useRealTimers();}
});

it('skips background source checks for uploads and Drive links without a shop copy',async()=>{
  rpc.mockResolvedValue({data:{machines,documents:[
    {...manual,driveId:null},{...manual,id:'link',name:'Link only',versions:[]},
  ]}});
  open();
  expect(await screen.findByText('Link only')).toBeVisible();
  expect(screen.queryByText('Source missing')).not.toBeInTheDocument();
  expect(rpc).toHaveBeenCalledTimes(1);
});

it('saves only new links when two admins add equipment to the same manual',async()=>{
  open();
  fireEvent.click(await screen.findByText('Manage'));
  // Undo a click on an existing link. It must not be replayed in the addition.
  fireEvent.click(screen.getByLabelText(/EX-014/));
  fireEvent.click(screen.getByLabelText(/EX-014/));
  fireEvent.click(screen.getByLabelText(/EX-015/));
  fireEvent.click(screen.getByText('Save for 2 machines'));
  await screen.findByText('Manage');
  expect(rpc.mock.calls.filter(([,p])=>!['catalog','inbox'].includes(p.p_action))).toEqual([
    ['equipment_manuals',{p_org:'org',p_action:'add_links',p_params:{id:manual.id,attach:['b'],expectedVersion:1,expectedExclusions:[]}}],
  ]);
});

it('refreshes saved links in the open editor while keeping local additions and search',async()=>{
  vi.useFakeTimers();
  try {
    const fleetRows=[...machines,{...machine,id:'c',serial:'EX-016'}];
    fleet.limit.mockResolvedValue({count:3,data:[{id:'c',updated_at:'today'}]});
    let linked=false;
    rpc.mockImplementation(async (_,p)=>{
      const catalogStamp=linked?'both':'first';
      const copy=linked ? {...manual,revision:2,assignments:{a:false,c:false}} : manual;
      return {data:p.p_action==='catalog'?{catalogStamp,machines:fleetRows,documents:[copy]}:
        p.p_action==='inbox'?{catalogStamp}:'doc'};
    });
    const view=open();
    await tick(60);
    fireEvent.click(screen.getByText('Manage'));
    const search=screen.getByLabelText('Search equipment');
    fireEvent.change(search,{target:{value:'EX-'}});
    fireEvent.click(screen.getByLabelText(/EX-015/));
    expect(screen.getByText(/1 currently attached/)).toBeVisible();
    expect(screen.getByText('2 selected')).toBeVisible();
    linked=true;
    await tick(5100);
    expect(screen.getByText(/2 currently attached/)).toBeVisible();
    expect(screen.getByText('3 selected')).toBeVisible();
    expect(screen.getByLabelText(/EX-015/)).toBeChecked();
    expect(screen.getByLabelText(/EX-016/)).toBeChecked();
    expect(search).toHaveValue('EX-');
    fireEvent.click(screen.getByText('Save for 3 machines'));
    await tick(60);
    expect(rpc).toHaveBeenCalledWith('equipment_manuals',{
      p_org:'org',p_action:'add_links',p_params:{id:manual.id,attach:['b'],expectedVersion:1,expectedExclusions:[]},
    });
    view.unmount();
  } finally {vi.useRealTimers();}
});

it.each([
  {change:'competing title',peer:{name:'Peer title',assignments:{a:false,b:false}},title:'Local title',count:2},
  {change:'publication before the next poll',peer:{},title:manual.name,count:1},
  {change:'new exclusion',peer:{assignments:{a:false,b:true}},title:manual.name,count:1},
])('keeps the opening revision check after a $change arrives',async({peer,title,count})=>{
  vi.useFakeTimers();
  try {
    let linked=false;
    rpc.mockImplementation(async (_,p)=>{
      const catalogStamp=linked?'both':'first';
      const copy=linked ? {...manual,revision:2,...peer} : manual;
      if (p.p_action==='edit'||p.p_action==='add_links') return {error:{code:'P0001',message:changedError}};
      return {data:p.p_action==='catalog'?{catalogStamp,machines,documents:[copy]}:{catalogStamp}};
    });
    const view=open();
    await tick(60);
    fireEvent.click(screen.getByText('Manage'));
    if (title!==manual.name) fireEvent.change(screen.getByLabelText('Manual title'),{target:{value:title}});
    fireEvent.click(screen.getByLabelText(/EX-015/));
    linked=true;
    await tick(5100);
    expect(screen.getByText(new RegExp(count+' currently attached'))).toBeVisible();
    expect(screen.getByText('2 selected')).toBeVisible();
    expect(screen.getByLabelText('Manual title')).toHaveValue(title);
    fireEvent.click(screen.getByText('Save for 2 machines'));
    await tick(60);
    expect(screen.getByRole('alert')).toHaveTextContent(changedError);
    const request=title===manual.name ?
      {p_action:'add_links',p_params:{id:manual.id,attach:['b'],expectedVersion:1,expectedExclusions:[]}} :
      {p_action:'edit',p_params:expect.objectContaining({revision:1,name:title})};
    expect(rpc.mock.calls.filter(([,p])=>!['catalog','inbox'].includes(p.p_action))).toEqual([
      ['equipment_manuals',{p_org:'org',...request}],
    ]);
    view.unmount();
  } finally {vi.useRealTimers();}
});

it('allows intentional reattachment of a previously excluded machine on a Drive link',async()=>{
  rpc.mockResolvedValueOnce({data:{machines,documents:[{...manual,versions:[],assignments:{a:false,b:true}}]}});
  open();
  fireEvent.click(await screen.findByText('Manage'));
  fireEvent.click(screen.getByLabelText(/EX-015/));
  fireEvent.click(screen.getByText('Save for 2 machines'));
  await screen.findByText('Manage');
  expect(rpc).toHaveBeenCalledWith('equipment_manuals',{p_org:'org',p_action:'add_links',
    p_params:{id:manual.id,attach:['b'],expectedVersion:0,expectedExclusions:['b']}});
});
