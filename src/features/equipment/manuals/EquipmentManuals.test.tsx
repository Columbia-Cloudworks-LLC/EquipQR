import { deferred } from '@vitest-harness/utils/deferred';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { EquipmentManuals } from './EquipmentManuals';

const files = vi.hoisted(() => ({ refreshSavedPdfs: vi.fn(), savedPdfs: vi.fn(), listManuals: vi.fn(), downloadPdf: vi.fn(), detach: vi.fn() }));
vi.mock('./manualFiles', () => ({ ...files, categories: { manual: 'Service manual' } }));
vi.mock('./offlineManuals',()=>({savedPdfs:files.savedPdfs,refreshSavedPdfs:files.refreshSavedPdfs}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'tech' } }) }));

function show(manage = false) {
  render(<QueryClientProvider client={new QueryClient()}>
    <EquipmentManuals org="org" equipment="loader" manage={manage} />
  </QueryClientProvider>);
}

const file = { id:'pump',version:1, name: 'Pump.pdf', path: 'org/loader/test', size: 1024, category: 'manual' };
beforeEach(() => {
  vi.clearAllMocks();
  files.savedPdfs.mockResolvedValue([]);
  files.refreshSavedPdfs.mockResolvedValue([]);
  files.listManuals.mockResolvedValue([file]);
});

it('offers read-only downloads when scanned by an assigned technician', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Manuals and documents (1)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Download Pump.pdf' }));
  expect(files.downloadPdf).toHaveBeenCalledWith(file);
  expect(screen.queryByText('Attach or manage manuals')).toBeNull();
  expect(screen.queryByLabelText('Detach Pump.pdf')).toBeNull();
});

it('requires explicit removal confirmation for an admin', async () => {
  show(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Manuals and documents (1)' }));
  fireEvent.click(screen.getByLabelText('Detach Pump.pdf'));
  fireEvent.click(screen.getByText('Cancel'));
  expect(files.detach).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('Detach Pump.pdf'));
  fireEvent.click(screen.getByText('Detach manual'));
  await waitFor(() => expect(files.detach).toHaveBeenCalledWith('org','loader','pump'));
});

it('does not show an empty document button for a viewer', async () => {
  files.listManuals.mockResolvedValue([]);
  show();
  await waitFor(() => expect(files.listManuals).toHaveBeenCalledWith('org', 'loader'));
  expect(screen.queryByText(/Manuals and documents/)).toBeNull();
});

it('refreshes the open dialog and download without polling an unpinned closed dialog',async()=>{
  vi.useFakeTimers();
  try {
    const tick=(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms);});
    show();
    await tick(50);
    fireEvent.click(screen.getByRole('button',{name:'Manuals and documents (1)'}));
    await tick(50);
    expect(screen.getByText(/v1 ·/)).toBeVisible();
    const revised={...file,version:2,path:'org/library/new.pdf'};
    files.listManuals.mockResolvedValue([revised]);
    await tick(5100);
    expect(screen.getByText(/v2 ·/)).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Download Pump.pdf'}));
    expect(files.downloadPdf).toHaveBeenCalledWith(revised);
    await tick(50);
    fireEvent.keyDown(screen.getByRole('dialog'),{key:'Escape'});
    await tick(50);
    const calls=files.listManuals.mock.calls.length;
    await tick(15000);
    expect(files.listManuals).toHaveBeenCalledTimes(calls);
  } finally {vi.useRealTimers();}
});

it('distinguishes a retained older copy from the current published download',async()=>{
  files.savedPdfs.mockResolvedValue([file]);
  files.listManuals.mockResolvedValue([{...file,version:2,path:'org/library/new.pdf'}]);
  show();
  fireEvent.click(await screen.findByRole('button',{name:'Manuals and documents (1)'}));
  expect(await screen.findByText(/v2 .*Offline v1 · Retrying update/)).toBeVisible();
  expect(screen.queryByText(/Saved offline/)).toBeNull();
  expect(screen.getByRole('button',{name:'Remove offline copy'})).toBeEnabled();
});

it('offers the new download immediately while the offline replacement is still in flight',async()=>{
  const next={...file,version:2,path:'org/library/new.pdf'};
  const transfer=deferred<typeof next[]>();
  files.savedPdfs.mockResolvedValue([file]);
  files.refreshSavedPdfs.mockReturnValue(transfer.promise);
  files.listManuals.mockResolvedValue([next]);
  show();
  fireEvent.click(await screen.findByRole('button',{name:'Manuals and documents (1)'}));
  expect(await screen.findByText(/v2 .*Offline v1 · Updating offline copy/)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Download Pump.pdf'}));
  expect(files.downloadPdf).toHaveBeenCalledWith(next);
  expect(files.refreshSavedPdfs).toHaveBeenCalledTimes(1);
  files.savedPdfs.mockResolvedValue([next]);
  transfer.resolve([next]);
  expect(await screen.findByText(/v2 .*Saved offline/)).toBeVisible();
});
