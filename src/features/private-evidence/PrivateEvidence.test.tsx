import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';
import PrivateEvidence from './PrivateEvidence';
import { EvidenceLink } from './EvidenceLink';
import { pathFor, type DocumentDetail, type Version } from './model';

const store = vi.hoisted(() => ({
  org: { id: 'shop', userRole: 'owner', userStatus: 'active', isSupportAccess: false },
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
vi.mock('./api', () => ({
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
  Object.assign(store.org, { userRole: 'owner', userStatus: 'active', isSupportAccess: false });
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
    expect(await screen.findByRole('button', { name: 'New document' })).toBeInTheDocument();
  });
  it('keeps the finished visit route owner-only', () => {
    store.org.userRole = 'admin';
    show(<PrivateEvidence />, pathFor({ subject: 'paper', subjectId: 'visit' }));
    expect(api.list).not.toHaveBeenCalled();
    expect(screen.getByRole('link')).toHaveAttribute('href', pathFor());
  });
  it('creates an assigned request with no file in the work order context', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'New document' }));
    fireEvent.change(screen.getByLabelText('Document type'), { target: { value: 'repair_approval' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Additional labor' } });
    fireEvent.change(screen.getByLabelText('Needed by'), { target: { value: '2027-01-02' } });
    fireEvent.click(button('Create record'));
    expect(await screen.findByText(/No file yet/)).toBeInTheDocument();
    expect(api.change).toHaveBeenCalledWith('shop', 'create', {
      ...context, kind: doc.kind, title: doc.title, assignedTo: 'user', neededBy: '2027-01-02',
    });
    fireEvent.click(button('Upload first file'));
    expect(screen.getByLabelText('Original file')).toHaveAttribute('type', 'file');
    expect(screen.getByLabelText('Next review')).toHaveAttribute('type', 'date');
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
  it('shows only the generic team notice to a member', async () => {
    store.org.userRole = 'member';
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
