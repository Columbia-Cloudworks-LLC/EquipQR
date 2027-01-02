import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import PrivateEvidence from './PrivateEvidence';
import { InlineDocument } from './InlineDocument';
import { EvidenceLink } from './EvidenceLink';
import { pathFor, type DocumentDetail, type Version } from './model';

const store = vi.hoisted(() => ({
  org: { id: 'shop', memberCount: 2, userRole: 'owner', userStatus: 'active', isSupportAccess: false },
  notice: vi.fn(),
}));
vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrganization: store.org }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user' } }) }));
vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({ timeZone: 'UTC', formatDateTime: (date: string) => date }),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: () => {
    const query = { select: () => query, eq: () => query, maybeSingle: store.notice };
    return query;
  } },
}));
vi.mock('@/utils/storageQuota', () => ({ validateStorageQuota:vi.fn().mockResolvedValue(true) }));
vi.mock('./api', () => ({
  rpc:vi.fn(),originalBlob:vi.fn(),
  keys: (org: string) => ['private-evidence', org], live: { retry: false, gcTime: 0 },
  fileTypes: 'application/pdf', choices: vi.fn(), list: vi.fn(), detail: vi.fn(), change: vi.fn(),
  download: vi.fn(), upload: vi.fn(), overview: vi.fn(),
}));

const context = { subject: 'ticket' as const, subjectId: 'job' };
const doc: DocumentDetail = {
  id: 'doc', ...context, subjectName: 'Pump service', kind: 'repair_approval', title: 'Additional labor',
  purpose: 'Signed copy', assignedName: 'Reviewer', assignedTo: 'user', revision: 1, flagged: false,
  archived: false, version: 0, decision: null, neededBy: null, expiresOn: null, validFrom: null,
  reviewOn: null, uses: [], events: [], versions: [],
};
const first: Version = {
  id: 'first', version: 1, bytes: 1242, contentType: 'application/pdf', sha256: 'a'.repeat(64),
  uploadedBy: 'Reviewer', uploadedAt: '2026-01-01', terms: null, decision: 'verify',
  validFrom: '2026-01-01', expiresOn: '2026-12-31', reviewOn: null,
};
function show(element = <PrivateEvidence />, path = pathFor(context)) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter initialEntries={[path]}>
    <QueryClientProvider client={client}>{element}</QueryClientProvider>
  </MemoryRouter>);
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(store.org, { memberCount: 2, userRole: 'owner', userStatus: 'active', isSupportAccess: false });
  vi.mocked(api.rpc).mockImplementation(async (_org,action) => action === 'catalog' ? {
    records:[{...context,name:doc.subjectName,serial:null,lender:null}], hashes:[],
  } : {});
  store.notice.mockResolvedValue({ data: null, error: null });
  vi.mocked(api.list).mockResolvedValue({
    context: doc.subjectName, reviewers: [{ id: 'user', name: 'Reviewer', owner: true }],
    documents: [{ ...doc, linked: [] }], owner: true,
  });
  vi.mocked(api.detail).mockResolvedValue(doc);
  vi.mocked(api.change).mockResolvedValue(doc);
});

describe('private documents', () => {
  it.each([{ userRole: 'member' }, { isSupportAccess: true }, { userStatus: 'pending' }])(
    'does not request documents for %o', access => {
      Object.assign(store.org, access);
      show();
      expect(screen.getByText(/require active owner/)).toBeInTheDocument();
      expect(api.list).not.toHaveBeenCalled();
    });
  it('opens the original from the sale checklist and returns to the same purchase', async () => {
    vi.mocked(api.detail).mockResolvedValue({
      ...doc, subject: 'acquisition', subjectId: 'deal', kind: 'sale_bill', version: 1, versions: [first],
    });
    show(<PrivateEvidence />, pathFor({ subject: 'acquisition', subjectId: 'deal' }) + '&document=doc');
    expect(await screen.findByRole('button', { name: 'Download v1' })).toBeEnabled();
    expect(api.detail).toHaveBeenCalledWith('shop', 'doc');
    expect(screen.queryByRole('button', { name: 'Link v1' })).toBeNull();
    expect(screen.getByRole('link', { name: /Back to acquisition/ })).toHaveAttribute('href', '/dashboard/acquisitions?id=deal');
    fireEvent.click(button('Documents'));
    expect(await screen.findByRole('button', { name: 'Track a missing document' })).toBeInTheDocument();
  });
  it('keeps the finished visit route owner-only', () => {
    store.org.userRole = 'admin';
    show(<PrivateEvidence />, pathFor({ subject: 'paper', subjectId: 'visit' }));
    expect(api.list).not.toHaveBeenCalled();
    expect(screen.getByRole('link')).toHaveAttribute('href', pathFor());
  });
  it('lets a solo owner schedule their own review without issuing an office notice', async () => {
    store.org.memberCount = 1;
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Additional labor/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Review later' }));
    expect(screen.queryByText('Request office review')).toBeNull();
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('You · Shop owner')).toBeVisible();
    fireEvent.change(dialog.getByLabelText('Needed by'), { target: { value: '2027-01-10' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save for later' }));
    await waitFor(() => expect(api.change).toHaveBeenCalledWith('shop', 'assign',
      expect.objectContaining({ id: doc.id, assignedTo: 'user', neededBy: '2027-01-10' })));
  });

  it('keeps a previously raised notice actionable when the owner is alone', async () => {
    store.org.memberCount = 1;
    vi.mocked(api.detail).mockResolvedValue({ ...doc, flagged: true });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Additional labor/ }));
    expect(await screen.findByRole('button', { name: 'Clear team notice' })).toBeVisible();
    expect(api.change).not.toHaveBeenCalled();
  });

  it('creates an assigned request with no file in the work order context', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Track a missing document' }));
    fireEvent.change(screen.getByLabelText('Document type'), { target: { value: 'repair_approval' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Additional labor' } });
    fireEvent.change(screen.getByLabelText('Needed by'), { target: { value: '2027-01-02' } });
    fireEvent.click(button('Create record'));
    expect(await screen.findByText(/No file yet/)).toBeInTheDocument();
    expect(api.change).toHaveBeenCalledWith('shop', 'create', {
      ...context, kind: doc.kind, title: doc.title, assignedTo: 'user', neededBy: '2027-01-02',
    });
    fireEvent.click(button('Upload first file'));
    const input = screen.getByLabelText('Choose private files');
    expect(input).toHaveAttribute('type', 'file');
    const original = new File(['example'],'approval.pdf',{type:'application/pdf'});
    fireEvent.change(input,{target:{files:[original]}});
    expect(screen.getByLabelText('Next review')).toHaveAttribute('type', 'date');
    expect(button('Save for review')).toBeEnabled();
  });
  it('reviews the newest upload, preserves the older original and records the review reason', async () => {
    const second = { ...first, version: 2, id: 'second', decision: null };
    vi.mocked(api.detail).mockResolvedValue({ ...doc, revision: 5, version: 2, versions: [second, first] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Additional labor/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Download v1' }));
    expect(api.download).toHaveBeenCalledWith('shop', doc.id, first);
    fireEvent.click(button('Verify version'));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Private reason or review notes'), { target: { value: 'Scope checked' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Verify this version' }));
    await waitFor(() => expect(api.change).toHaveBeenCalledWith('shop', 'verify',
      { id: doc.id, revision: 5, versionId: 'second', note: 'Scope checked' }));
  });
  it('prevents expired use and pins a covered service date to a specific version and job', async () => {
    vi.mocked(api.detail).mockResolvedValue({ ...doc, revision: 3, version: 1, decision: 'verify', versions: [first] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Additional labor/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Link v1' }));
    const dialog = within(screen.getByRole('dialog'));
    const date = dialog.getByLabelText('Date of use');
    const submit = dialog.getByRole('button', { name: 'Link this version' });
    fireEvent.change(date, { target: { value: '2027-01-01' } });
    expect(submit).toBeDisabled();
    fireEvent.change(date, { target: { value: '2026-09-01' } });
    fireEvent.change(dialog.getByLabelText('Use and supporting reference'), { target: { value: 'Visit 27' } });
    fireEvent.click(submit);
    await waitFor(() => expect(api.change).toHaveBeenCalledWith('shop', 'link', {
      ...context, id: doc.id, revision: 3, versionId: 'first', usedOn: '2026-09-01', note: 'Visit 27',
    }));
  });
  it('withdraws a single mistaken link without revoking the file', async () => {
    const use = {
      target: context.subject, id: 'job', name: doc.subjectName, version: 1, useId: 'use-1', reason: 'Intake',
      withdrawnAt: null, withdrawalReason: null, withdrawnBy: null, actor: 'Reviewer', at: '2026-12-20',
      revoked: false, usedOn: '2026-11-01',
    };
    vi.mocked(api.detail).mockResolvedValue({ ...doc, revision: 4, version: 1, decision: 'verify',
      versions: [first], uses: [use] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Additional labor/ }));
    expect(await screen.findByRole('button', { name: 'Link v1' })).toBeDisabled();
    fireEvent.click(button('Withdraw link'));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Private reason or review notes'), { target: { value: 'Wrong date' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Withdraw link' }));
    await waitFor(() => expect(api.change).toHaveBeenCalledWith('shop', 'withdraw',
      expect.objectContaining({ id: doc.id, revision: 4, useId: 'use-1', note: 'Wrong date' })));
  });
  it('prompts an admin to reassign a document when its reviewer loses access', async () => {
    vi.mocked(api.list).mockResolvedValue({ context: doc.subjectName, reviewers: [], owner: true,
      documents: [{ ...doc, version: 1, decision: 'verify', linked: [] }] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Needs action 1/ }));
    expect(screen.getByText('Reassign')).toBeInTheDocument();
  });
  it('shows a renewal hint only for changed Drive files, even when duplicates are selectable', async () => {
    const saved = { ...doc,version:1,driveId:'original-file',linked:[] };
    const updated = { ...saved,id:'second',title:'Updated labor',driveId:'changed-file' };
    const item = { name:'Original.pdf',id:saved.driveId,hash:first.sha256,mime:first.contentType,
      size:first.bytes,path:'',parent:'folder' };
    vi.mocked(api.list).mockResolvedValue({ context:null,reviewers:[],documents:[saved,updated],owner:true });
    vi.mocked(api.rpc).mockImplementation(async (_org,action) => action === 'inbox' ? {
      folder:'folder',name:'Records',items:[item,{ ...item,id:updated.driveId,name:'Revised.pdf',hash:'b'.repeat(64) }],
    } : { records:[{ ...context,name:doc.subjectName,serial:null,lender:null }],hashes:[first.sha256] });
    show(<PrivateEvidence />, '/dashboard/private-evidence');
    fireEvent.click(await screen.findByRole('button',{name:'Drive inbox'}));
    fireEvent.click(await screen.findByRole('button',{name:'Review 2 files'}));

    const duplicate = await screen.findByRole('checkbox',{name:'Select Original'});
    expect(duplicate).toBeDisabled();
    expect(screen.getByText('Duplicates')).toBeInTheDocument();
    expect(screen.getByText('Existing records · Possible renewal')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Skip duplicates'));
    expect(duplicate).toBeEnabled();
    expect(screen.getAllByText(/Possible renewal/)).toHaveLength(1);
  });
  it.each([true, false])('saves the title preference when filing a folder link (follow=%s)', async follow => {
    vi.mocked(api.rpc).mockImplementation(async (_org, action) => action === 'inbox' ? {
      folder:'folder', items:[{ name:'Pump_service.pdf',id:'policy-file',hash:first.sha256,mime:first.contentType,
        size:first.bytes,path:'',parent:'folder' }],
    } : { records:[{...context,name:doc.subjectName,serial:null,lender:null}], hashes:[] });
    show(<PrivateEvidence />, '/dashboard/private-evidence');
    fireEvent.click(await screen.findByRole('button',{name:'Drive inbox'}));
    fireEvent.click(await screen.findByRole('button',{name:'Keep in Google Drive'}));
    fireEvent.click(await screen.findByRole('button',{name:'Review 1 file'}));
    fireEvent.change(await screen.findByLabelText('File under'),{target:{value:'ticket/job'}});
    fireEvent.change(await screen.findByLabelText('Document type'),{target:{value:'repair_approval'}});
    const title = screen.getByLabelText('Title');
    expect(title).toHaveValue('Pump service');
    if (!follow) fireEvent.change(title,{target:{value:'My custom title'}});
    fireEvent.click(button('Save link'));
    await waitFor(() => expect(api.change).toHaveBeenCalledWith('shop','create',expect.objectContaining({
      title:follow ? 'Pump service' : 'My custom title', driveId:'policy-file', followDriveTitle:follow,
    })));
    expect(api.upload).not.toHaveBeenCalled();
  });

  it.each([true, false])('edits a saved title or resumes following the scanned filename (follow=%s)', async follow => {
    const saved = { ...doc, driveId:'policy-file', driveFolder:'folder', followDriveTitle:!follow,
      driveHash:first.sha256, title:follow ? 'My custom title' : 'Pump service', versions:[first], version:1 };
    vi.mocked(api.detail).mockResolvedValue(saved);
    vi.mocked(api.rpc).mockResolvedValue({ folder:'folder',checked:'2026-12-30', items:[
      { id:'policy-file', name:'Pump_service.pdf', hash:first.sha256, size:first.bytes, mime:first.contentType, path:'',parent:'folder' },
    ] });
    show();
    fireEvent.click(await screen.findByText(doc.title));
    fireEvent.click(await screen.findByRole('button',{name:'Edit title'}));
    const dialog = within(await screen.findByRole('dialog'));
    const input = dialog.getByLabelText('Title');
    const toggle = dialog.getByLabelText('Follow Drive filename');
    const submit = dialog.getByRole('button',{name:'Save title'});
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(submit).toBeDisabled();
    if (follow) {
      fireEvent.click(toggle);
      expect(input).toHaveValue('Pump service');
    } else {
      fireEvent.change(input,{target:{value:'  '}});
      expect(toggle).not.toBeChecked();
      expect(submit).toBeDisabled();
      fireEvent.change(input,{target:{value:'Office copy'}});
    }
    fireEvent.click(submit);
    await waitFor(() => expect(api.change).toHaveBeenCalledWith('shop','rename',expect.objectContaining({
      id:doc.id,revision:doc.revision,title:follow ? 'Pump service' : 'Office copy',followDriveTitle:follow,
    })));
    expect(api.upload).not.toHaveBeenCalled();
  });

  it('keeps a pasted Drive link separate from copies and verified versions', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', {name:'Add documents'}));
    fireEvent.click(await screen.findByRole('button',{name:'Keep in Google Drive'}));
    const input = screen.getByLabelText('Google Drive file link');
    fireEvent.change(input,{target:{value:'https://example.org/file/d/abcdefghijkl/view'}});
    expect(button('Add link')).toBeDisabled();
    fireEvent.change(input,{target:{value:'https://drive.google.com/file/d/abcdefghijkl/view'}});
    fireEvent.click(button('Add link'));
    fireEvent.change(await screen.findByLabelText('Document type'),{target:{value:'repair_approval'}});
    fireEvent.change(screen.getByLabelText('Title'),{target:{value:'Authorization'}});
    expect(screen.queryByRole('button',{name:'Select matches'})).toBeNull();
    fireEvent.click(button('Save link'));
    await waitFor(() => expect(api.change).toHaveBeenCalledWith('shop','create',
      {...context,title:'Authorization',kind:'repair_approval',driveId:'abcdefghijkl',followDriveTitle:false}));
    expect(api.upload).not.toHaveBeenCalled();
    expect(api.change).toHaveBeenCalledTimes(1);
  });
  it('tracks a customer policy from the rental without creating a version', async () => {
    show(<InlineDocument org="shop" context={{subject:'rental',subjectId:'rental'}} name="Loader" kinds={['liability']}
      customer={{id:'cust',name:'Apex'}} />);
    fireEvent.click(button('Add document'));
    fireEvent.click(button('Track as missing'));
    fireEvent.click(button('Track missing file'));
    await waitFor(() => expect(api.change).toHaveBeenCalledWith('shop','create',expect.objectContaining({
      subject:'customer',subjectId:'cust',kind:'liability',
    })));
    expect(api.upload).not.toHaveBeenCalled();
  });
  it('binds the exact verified copy and checks coverage before selecting it', async () => {
    const select = vi.fn();
    const machine = {subject:'rental' as const,subjectId:'rental'};
    const v = { ...first,contentType:'image/png',expiresOn:'2027-02-01' };
    vi.mocked(api.upload).mockResolvedValue('first');
    vi.mocked(api.detail).mockResolvedValue({...doc,...machine,version:1,revision:2,versions:[{...v,decision:null}]});
    vi.mocked(api.change).mockResolvedValueOnce({...doc,...machine}).mockResolvedValueOnce({
      ...doc,...machine,version:1,versions:[v],kind:'liability',
    });
    const original = URL.createObjectURL;
    const revoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:local-test');
    URL.revokeObjectURL = vi.fn();
    try {
      show(<InlineDocument org="shop" context={machine} name="Excavator" kinds={['liability']}
        firstDay="2027-01-01" lastDay="2027-01-18" use={select} />);
      fireEvent.click(button('Add document'));
      const file = new File(['test'],'certificate.png',{type:'image/png'});
      fireEvent.change(screen.getByLabelText('Choose private files'),{target:{files:[file]}});
      fireEvent.load(await screen.findByRole('img',{name:'Original document'}));
      fireEvent.change(screen.getByLabelText(/What did you check/),{target:{value:'Dates and customer checked'}});
      fireEvent.change(screen.getByLabelText('Expires on'),{target:{value:'2027-01-12'}});
      expect(button('Verify and use')).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Expires on'),{target:{value:'2027-02-01'}});
      fireEvent.click(button('Verify and use'));
      await waitFor(() => expect(select).toHaveBeenCalledWith(expect.objectContaining({id:'first',document:'doc'})));
      expect(api.change).toHaveBeenLastCalledWith('shop','verify',{id:'doc',revision:2,versionId:'first',note:'Dates and customer checked'});
    } finally {
      URL.createObjectURL = original;
      URL.revokeObjectURL = revoke;
    }
  });
  it('shows only the generic team notice to a member', async () => {
    store.org.userRole = 'member';
    vi.mocked(api.rpc).mockImplementation(async (_org,action) => action === 'catalog' ? {
    records:[{...context,name:doc.subjectName,serial:null,lender:null}], hashes:[],
  } : {});
  store.notice.mockResolvedValue({ data: { subject_id: 'job' }, error: null });
    show(<EvidenceLink org="shop" context={context} />);
    expect(await screen.findByRole('status')).toHaveTextContent('Office review requested');
    expect(screen.queryByRole('link')).toBeNull();
    expect(api.overview).not.toHaveBeenCalled();
    expect(api.list).not.toHaveBeenCalled();
  });
  it('warns office staff about a revoked link on the parent record without rendering the title', async () => {
    vi.mocked(api.overview).mockResolvedValue([{ ...doc, revoked: true, linked: true }]);
    show(<EvidenceLink org="shop" context={context} />);
    expect(await screen.findByText('Linked verification revoked')).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', pathFor(context));
    expect(screen.queryByText(doc.title)).toBeNull();
    expect(api.list).not.toHaveBeenCalled();
  });
});
