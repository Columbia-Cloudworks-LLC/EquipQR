import { timezoneOptionsFor } from '@/types/settings';
import React from 'react';
import { fireEvent, renderAsPersona, screen } from '@vitest-harness/utils/test-utils';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Settings from './Settings';

vi.mock('@/hooks/useAuth', () => ({
  useAuth: vi.fn(() => ({
    user: { id: 'user-1', email: 'test@test.com' }
  }))
}));

vi.mock('@/contexts/useUser', () => ({
  useUser: vi.fn(() => ({
    currentUser: { id: 'user-1', name: 'Test User', email: 'test@test.com', avatar_url: null },
    setCurrentUser: vi.fn()
  }))
}));

vi.mock('@/contexts/SettingsContext', () => ({
  SettingsProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));

vi.mock('@/contexts/useSettings', () => ({
  useSettings: vi.fn(() => ({
    resetSettings: vi.fn()
  }))
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          single: () => Promise.resolve({ data: { email_private: false }, error: null })
        })
      })
    })
  }
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn()
  }
}));

vi.mock('@/components/settings/PersonalizationSettings', () => ({
  default: () => <div data-testid="personalization-settings">Personalization Settings</div>
}));

vi.mock('@/components/settings/ProfileSettings', () => ({
  default: () => <div data-testid="profile-settings">Profile Settings</div>
}));

vi.mock('@/components/settings/EmailPrivacySettings', () => ({
  EmailPrivacySettings: () => <div data-testid="email-privacy-settings">Email Privacy Settings</div>
}));

vi.mock('@/components/settings/SensitivePrivacySettings', () => ({
  SensitivePrivacySettings: () => <div data-testid="sensitive-privacy-settings">Sensitive Privacy Settings</div>
}));

vi.mock('@/components/settings/TelemetryConsentSettings', () => ({
  TelemetryConsentSettings: () => <div data-testid="telemetry-consent-settings" />,
}));

vi.mock('@/components/security/SecurityStatus', () => ({
  SecurityStatus: () => <div data-testid="security-status">Security Status</div>
}));

vi.mock('@/components/session/SessionStatus', () => ({
  SessionStatus: () => <div data-testid="session-status">Session Status</div>
}));

vi.mock('@/components/settings/NotificationSettings', () => ({
  default: () => <div data-testid="notification-settings">Notification Settings</div>
}));

vi.mock('@/components/settings/DeleteAccountDialog', () => ({
  default: () => null,
}));

describe('Settings Page', () => {
  beforeEach(() => vi.clearAllMocks());

  function open(hash = '') {
    renderAsPersona(<Settings />, 'owner', { initialEntries: ['/dashboard/settings' + hash] });
  }

  it.each(['', '#profile', '#personalization', '#danger-zone'])('keeps the profile entry point %s', hash => {
    open(hash);
    expect(screen.getByRole('heading', { name: 'Profile & display' })).toBeInTheDocument();
    expect(screen.getByText('Test User')).toBeInTheDocument();
    expect(screen.getByText('test@test.com')).toBeInTheDocument();
    expect(screen.getByTestId('profile-settings')).toBeInTheDocument();
    expect(screen.getByTestId('personalization-settings')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeInTheDocument();
    expect(screen.queryByTestId('session-status')).not.toBeInTheDocument();
  });

  it('keeps a device time zone available after changing it', () => {
    const zones = timezoneOptionsFor('Asia/Kathmandu', 'America/Toronto').map(option => option.value);
    expect(zones).toEqual(expect.arrayContaining(['America/Toronto', 'Asia/Kathmandu']));
    expect(new Set(zones).size).toBe(zones.length);
  });

  it('reviews a reset without changing settings on cancel', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Reset date and time preferences?');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('opens notification preferences separately', () => {
    open('#notifications');
    expect(screen.getByTestId('notification-settings')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-settings')).not.toBeInTheDocument();
  });

  it('opens the session and security status from a bookmark', () => {
    open('#security');
    expect(screen.getByRole('link', { name: 'Reset password' })).toHaveAttribute('href', '/auth/reset-password');
    expect(screen.getByTestId('session-status')).toBeInTheDocument();
    expect(screen.getByTestId('security-status')).toBeInTheDocument();
  });

  it('waits for saved privacy choices and keeps request links separate from administration', async () => {
    open('#privacy');
    expect(await screen.findByTestId('email-privacy-settings')).toBeInTheDocument();
    expect(screen.getByTestId('sensitive-privacy-settings')).toBeInTheDocument();
    expect(screen.getByTestId('telemetry-consent-settings')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Submit Privacy Request' })).toHaveAttribute('href', '/privacy-request');
    expect(screen.getByRole('link', { name: 'View Privacy Policy' })).toHaveAttribute('href', '/privacy-policy');
    expect(screen.queryByRole('link', { name: /DSR cockpit/i })).not.toBeInTheDocument();
  });
});
