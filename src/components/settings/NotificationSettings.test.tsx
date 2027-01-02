import { fireEvent, render, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import NotificationSettings from './NotificationSettings';

const mutate = vi.fn();
const team = { organization_id: 'org', team_id: 'team', team_name: 'Shop', user_role: 'manager', has_access: true };
const teams = vi.fn(() => [team]);
let settings: { organization_id: string; team_id: string; enabled: boolean; statuses: string[] }[] = [];
vi.mock('@/hooks/useNotificationSettings', () => ({
  useUserTeamsForNotifications: () => ({ data: teams() }),
  useNotificationSettings: () => ({ data: settings }),
  useUpdateNotificationSettings: () => ({ mutate, isPending: false }),
}));

it('shows standard alerts and can explicitly silence them', () => {
  settings = [];
  render(<NotificationSettings />);
  expect(screen.getByText(/plus new submissions/)).toBeVisible();
  const toggle = screen.getByRole('switch');
  expect(toggle).toBeChecked();
  fireEvent.click(toggle);
  expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ enabled: false, statuses: [] }));
});

it('lets staff customize the default set, including separate request updates', () => {
  settings = [];
  render(<NotificationSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Customize alerts' }));
  fireEvent.click(screen.getByLabelText('Shop updates on my requests'));
  expect(mutate).toHaveBeenCalledWith(expect.objectContaining({
    enabled: true, statuses: expect.not.arrayContaining(['updates']),
  }));
});

it('re-enables standard alerts after silencing the team without custom choices', () => {
  settings = [{ ...team, enabled: false, statuses: [] }];
  render(<NotificationSettings />);
  const toggle = screen.getByRole('switch');
  expect(screen.getByText(/standard alerts for your role/)).toBeVisible();
  fireEvent.click(toggle);
  expect(mutate).toHaveBeenCalledWith({ organizationId: 'org', teamId: 'team', standard: true });
  expect(toggle).not.toBeChecked();
});

it('resumes saved choices after a pause without broadening the subscription', () => {
  settings = [{ ...team, enabled: false, statuses: ['submitted'] }];
  render(<NotificationSettings />);
  expect(screen.getByText(/resume your saved choices/)).toBeVisible();
  fireEvent.click(screen.getByRole('switch'));
  expect(mutate).toHaveBeenCalledWith({
    organizationId: 'org', teamId: 'team', enabled: true, statuses: ['submitted'],
  });
});

it.each([true, false])('can restore standard alerts with saved choices (enabled %s)', (enabled) => {
  settings = [{ ...team, enabled, statuses: ['completed'] }];
  const { rerender } = render(<NotificationSettings />);
  fireEvent.click(screen.getByRole('button', { name: 'Restore standard alerts' }));
  expect(mutate).toHaveBeenCalledWith({ organizationId: 'org', teamId: 'team', standard: true });
  settings = [];
  rerender(<NotificationSettings />);
  expect(screen.getByText(/plus new submissions/)).toBeVisible();
  expect(screen.getByRole('switch')).toBeChecked();
});

it('explains why viewer-only teams have no work order alert choices', () => {
  teams.mockReturnValueOnce([]);
  render(<NotificationSettings />);
  expect(screen.getByText('No teams with notification settings')).toBeVisible();
  expect(screen.getByText(/only Viewer access do not receive work order alerts/)).toHaveTextContent(
    'Owners, admins, team managers, technicians and requestors',
  );
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
});
