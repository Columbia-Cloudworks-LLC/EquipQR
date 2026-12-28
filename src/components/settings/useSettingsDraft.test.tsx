import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Link, MemoryRouter, useLocation } from 'react-router-dom';
import { useSettingsDraft } from './useSettingsDraft';

function Editor() {
  useSettingsDraft(true);
  useSettingsDraft(true);
  const { pathname } = useLocation();
  return <p>{pathname}</p>;
}

afterEach(() => vi.restoreAllMocks());

it('asks once before following a link outside the settings editor', () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<MemoryRouter initialEntries={['/dashboard/settings']}>
    <Editor />
    <Link to="/dashboard">Home</Link>
  </MemoryRouter>);
  fireEvent.click(screen.getByText('Home'));
  expect(screen.getByText('/dashboard/settings')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Home'));
  expect(screen.getByText('/dashboard')).toBeInTheDocument();
  expect(confirm).toHaveBeenCalledTimes(2);
});
