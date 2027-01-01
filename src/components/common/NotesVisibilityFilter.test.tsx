import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import NotesVisibilityFilter from './NotesVisibilityFilter';
import { filterNotesByVisibility } from './noteCardPermissions';

describe('NotesVisibilityFilter', () => {
  it.each([
    ['private', 'You haven’t added any private notes here.'],
    ['public', 'No shared notes yet.'],
  ] as const)('keeps the %s filter and offers a way back when nothing matches', (value, message) => {
    const onChange = vi.fn();
    render(<NotesVisibilityFilter value={value} onChange={onChange} noMatches />);
    expect(screen.getByRole('combobox', { name: 'Filter notes by visibility' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(message);
    fireEvent.click(screen.getByRole('button', { name: 'Show all notes' }));
    expect(onChange).toHaveBeenCalledWith('all');
  });

  it('limits My private notes to the signed-in author, even if more notes are visible', () => {
    const mine = { id: 'own', author_id: 'me', is_private: true };
    const other = { id: 'other', author_id: 'teammate', is_private: true };
    const shared = { id: 'team', author_id: 'me', is_private: false };
    const notes = [mine, other, shared];
    expect(filterNotesByVisibility(notes, 'private', 'me')).toEqual([mine]);
    expect(filterNotesByVisibility(notes, 'public', 'me')).toEqual([shared]);
    expect(filterNotesByVisibility(notes, 'all', 'me')).toEqual(notes);
  });
});
