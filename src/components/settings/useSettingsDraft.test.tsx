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

it('restores a cancelled history traversal before the router discards the editor', () => {
  const previous = window.history.state;
  window.history.replaceState({ idx: 3 }, '');
  const go = vi.spyOn(window.history, 'go').mockImplementation(() => {});
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<MemoryRouter><Editor /></MemoryRouter>);
  window.dispatchEvent(new PopStateEvent('popstate', { state: { idx: 1 } }));
  expect(go).toHaveBeenCalledWith(2);
  window.dispatchEvent(new PopStateEvent('popstate', { state: { idx: 3 } }));
  expect(confirm).toHaveBeenCalledOnce();
  window.history.replaceState(previous, '');
});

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
