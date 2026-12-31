import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { EquipmentManuals } from './EquipmentManuals';

const files = vi.hoisted(() => ({ listManuals: vi.fn(), downloadPdf: vi.fn(), detach: vi.fn() }));
vi.mock('./manualFiles', () => ({ ...files, categories: { manual: 'Service manual' } }));
vi.mock('./offlineManuals',()=>({savedPdfs:vi.fn().mockResolvedValue([])}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'tech' } }) }));

function show(manage = false) {
  render(<QueryClientProvider client={new QueryClient()}>
    <EquipmentManuals org="org" equipment="loader" manage={manage} />
  </QueryClientProvider>);
}

const file = { id:'pump',version:1, name: 'Pump.pdf', path: 'org/loader/test', size: 1024, category: 'manual' };
beforeEach(() => {
  vi.clearAllMocks();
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
