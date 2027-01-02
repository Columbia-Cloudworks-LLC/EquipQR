import React from 'react';
import { render, screen, fireEvent, waitFor } from '@vitest-harness/utils/test-utils';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import EquipmentNotesTab from './EquipmentNotesTab';
import * as equipmentNotesServiceModule from '@/features/equipment/services/equipmentNotesService';

vi.mock('@/hooks/useAuth', () => ({
  useAuth: vi.fn(() => ({
    user: { id: 'user-1', email: 'test@example.com', user_metadata: { name: 'Test User' } },
  })),
}));

vi.mock('@/hooks/useNotesSectionContext', () => ({
  useNotesSectionContext: vi.fn(() => ({
    isOrgAdmin: true,
    isTeamManager: true,
    editWindowHours: 24,
    isViewerOrRequestor: false,
  })),
}));

vi.mock('@/features/equipment/services/equipmentNotesService', () => ({
  getEquipmentNotesWithImages: vi.fn(),
  deleteEquipmentNoteImage: vi.fn(),
  createEquipmentNoteWithImages: vi.fn(),
  updateEquipmentNote: vi.fn(),
  deleteEquipmentNote: vi.fn(),
  addImagesToEquipmentNote: vi.fn(),
  uploadEquipmentNoteImage: vi.fn(),
}));

vi.mock('@/components/common/InlineNoteComposer', () => ({
  default: ({ onSubmit, onCancel }: { onSubmit: (data: { content: string; hoursWorked: number; isPrivate: boolean; images: unknown[] }) => void; onCancel: () => void }) => (
    <div data-testid="note-composer">
      <button onClick={() => onSubmit({ content: 'Test note', hoursWorked: 0, isPrivate: false, images: [] })}>
        Submit
      </button>
      <button onClick={onCancel}>Cancel</button>
    </div>
  ),
}));

const mockNotes = [
  {
    id: 'note-1',
    equipment_id: 'eq-1',
    content: 'Test note 1',
    author_id: 'user-1',
    created_at: '2024-01-15T00:00:00Z',
    updated_at: '2024-01-15T00:00:00Z',
    hours_worked: 2,
    is_private: false,
    author_name: 'Test User',
    images: [],
  },
];

describe('EquipmentNotesTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(equipmentNotesServiceModule.getEquipmentNotesWithImages).mockResolvedValue(mockNotes);
  });

  it('renders notes tab with card content', async () => {
    render(<EquipmentNotesTab equipmentId="eq-1" organizationId="org-1" />);

    await waitFor(() => {
      expect(screen.getByText('Test note 1')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('image-gallery')).not.toBeInTheDocument();
  });

  it('shows note composer when add button is clicked', async () => {
    render(<EquipmentNotesTab equipmentId="eq-1" organizationId="org-1" />);

    await waitFor(() => {
      expect(screen.getByText('Test note 1')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Add Note'));

    await waitFor(() => {
      expect(screen.getByTestId('note-composer')).toBeInTheDocument();
    });
  });

  it('opens the composer from the mobile shortcut on an existing notes tab', async () => {
    const { rerender } = render(<EquipmentNotesTab equipmentId="eq-1" organizationId="org-1" />);
    await screen.findByText('Add Note');
    rerender(<EquipmentNotesTab equipmentId="eq-1" organizationId="org-1" noteRequest={1} />);
    expect(await screen.findByTestId('note-composer')).toBeInTheDocument();
  });

  it('retries only failed attachments on the saved note', async () => {
    const photo = new File(['photo'], 'repair.jpg', { type: 'image/jpeg' });
    vi.mocked(equipmentNotesServiceModule.createEquipmentNoteWithImages)
      .mockResolvedValueOnce({ ...mockNotes[0], pendingPhotos: [photo] });
    render(<EquipmentNotesTab equipmentId="eq-1" organizationId="org-1" />);
    fireEvent.click(await screen.findByText('Add Note'));
    fireEvent.click(await screen.findByText('Submit'));
    fireEvent.click(await screen.findByText('Retry photos'));
    expect(equipmentNotesServiceModule.uploadEquipmentNoteImage).toHaveBeenCalledWith('eq-1', 'note-1', photo, 'org-1');
    await waitFor(() => expect(screen.queryByText('Retry photos')).not.toBeInTheDocument());
    expect(equipmentNotesServiceModule.createEquipmentNoteWithImages).toHaveBeenCalledOnce();
  });

  it('creates note when submitted', async () => {
    const newNote = {
      id: 'note-2',
      equipment_id: 'eq-1',
      content: 'Test note',
      author_id: 'user-1',
      created_at: '2024-01-16T00:00:00Z',
      updated_at: '2024-01-16T00:00:00Z',
      hours_worked: 0,
      is_private: false,
      author_name: 'Test User',
      images: [],
    };
    vi.mocked(equipmentNotesServiceModule.createEquipmentNoteWithImages).mockResolvedValue(newNote);

    render(<EquipmentNotesTab equipmentId="eq-1" organizationId="org-1" />);

    fireEvent.click(await screen.findByText('Add Note'));
    fireEvent.click(await screen.findByText('Submit'));

    await waitFor(() => {
      expect(equipmentNotesServiceModule.createEquipmentNoteWithImages).toHaveBeenCalled();
    });
  });
});
