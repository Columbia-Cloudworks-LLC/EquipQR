import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { EquipmentManuals } from './EquipmentManuals';

const files = vi.hoisted(() => ({ listManuals: vi.fn(), downloadPdf: vi.fn(), removeManuals: vi.fn(), attachPdf: vi.fn() }));
vi.mock('./manualFiles', () => ({ ...files, categories: { manual: 'Service manual' } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'tech' } }) }));

function show(manage = false) {
  render(<QueryClientProvider client={new QueryClient()}>
    <EquipmentManuals org="org" equipment="loader" manage={manage} />
  </QueryClientProvider>);
}

const file = { name: 'Pump.pdf', path: 'org/loader/test', size: 1024, category: 'Manual' };
beforeEach(() => {
  vi.clearAllMocks();
  files.listManuals.mockResolvedValue([file]);
});

it('offers read-only downloads when scanned by an assigned technician', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Manuals and documents (1)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Download Pump.pdf' }));
  expect(files.downloadPdf).toHaveBeenCalledWith(file);
  expect(screen.queryByText('Attach PDF')).toBeNull();
  expect(screen.queryByLabelText('Remove Pump.pdf')).toBeNull();
});

it('requires explicit removal confirmation for an admin', async () => {
  show(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Manuals and documents (1)' }));
  fireEvent.click(screen.getByLabelText('Remove Pump.pdf'));
  fireEvent.click(screen.getByText('Cancel'));
  expect(files.removeManuals).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('Remove Pump.pdf'));
  fireEvent.click(screen.getByText('Remove PDF'));
  await waitFor(() => expect(files.removeManuals).toHaveBeenCalledWith([file]));
});

it('does not show an empty document button for a viewer', async () => {
  files.listManuals.mockResolvedValue([]);
  show();
  await waitFor(() => expect(files.listManuals).toHaveBeenCalledWith('org', 'loader'));
  expect(screen.queryByText(/Manuals and documents/)).toBeNull();
});
