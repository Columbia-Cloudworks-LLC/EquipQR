import { fireEvent, render, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import NotificationSettings from './NotificationSettings';

const mutate = vi.fn();
vi.mock('@/hooks/useNotificationSettings', () => ({
  useUserTeamsForNotifications: () => ({ data: [{ organization_id: 'org', team_id: 'team', team_name: 'Shop' }] }),
  useNotificationSettings: () => ({ data: [] }),
  useUpdateNotificationSettings: () => ({ mutate, isPending: false }),
}));

it('sends real statuses on first enable and waits for confirmed settings to update the switch', () => {
  render(<NotificationSettings />);
  const toggle = screen.getByRole('switch');
  fireEvent.click(toggle);
  expect(mutate).toHaveBeenCalledWith(expect.objectContaining({
    enabled: true, statuses: expect.arrayContaining(['submitted', 'completed']),
  }));
  expect(toggle).not.toBeChecked();
});
