import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PasswordRecovery from './PasswordRecovery';

const { request, update, safety, auth } = vi.hoisted(() => ({
  request: vi.fn(), update: vi.fn(), safety: vi.fn(),
  auth: { user: { id: 'test' }, isLoading: false, signOut: vi.fn(), recoveringPassword: false },
}));
vi.mock('@/lib/hibpPasswordCheck', () => ({ checkPasswordBreachedHibp: safety }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { auth: { updateUser: update, resetPasswordForEmail: request } },
}));

const show = () => render(
  <MemoryRouter initialEntries={['/auth/reset-password?from=email']}><PasswordRecovery /></MemoryRouter>,
);

describe('Password recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    safety.mockResolvedValue({ status: 'ok', breached: false });
    vi.stubEnv('VITE_TURNSTILE_SITEKEY', '');
    auth.recoveringPassword = false;
  });

  afterEach(() => { vi.unstubAllEnvs(); });

  it('never treats a callback URL and a regular session as recovery proof', async () => {
    request.mockResolvedValue({ error: null });
    show();
    expect(screen.getByText(/invalid or has expired/)).toBeVisible();
    expect(screen.queryByLabelText('New password')).toBeNull();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'demo@example.invalid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText(/If there’s an account/)).toBeVisible();
    expect(request).toHaveBeenCalledWith('demo@example.invalid', {
      redirectTo: window.location.origin + '/auth/reset-password?from=email',
    });
    expect(update).not.toHaveBeenCalled();
  });

  it('ends a recovery session when cancelling before updating the password', () => {
    auth.recoveringPassword = true;
    show();
    expect(screen.queryByText('Back to sign in')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel and sign out here' }));
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(update).not.toHaveBeenCalled();
  });

  it.each([{ status: 'ok', breached: true }, { status: 'error' }])('blocks unsafe or unverified passwords %s', async result => {
    auth.recoveringPassword = true;
    safety.mockResolvedValueOnce(result);
    show();
    for (const label of ['New password', 'Confirm new password']) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: 'sample-recovery!87' } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/breach|safety/i);
    expect(update).not.toHaveBeenCalled();
  });

  it('offers a logout retry without submitting a changed password again', async () => {
    auth.recoveringPassword = true;
    update.mockResolvedValue({ error: null });
    auth.signOut.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    show();
    for (const label of ['New password', 'Confirm new password']) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: 'sample-recovery!87' } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText(/session is still open/)).toBeVisible();
    expect(screen.queryByText('Back to sign in')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry sign out' }));
    expect(await screen.findByText(/Could not sign out/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry sign out' }));
    expect(await screen.findByText('Password updated')).toBeVisible();
    expect(update).toHaveBeenCalledOnce();
  });

  it('requires matching passwords and signs out only after an accepted update', async () => {
    auth.recoveringPassword = true;
    update.mockResolvedValueOnce({ error: new Error('expired') }).mockResolvedValueOnce({ error: null });
    show();
    const button = screen.getByRole('button', { name: 'Update password' });
    const password = '  a-long-test-value!7  ';
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: password } });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: password } });
    fireEvent.click(button);
    expect(await screen.findByText(/Could not update/)).toBeVisible();
    expect(auth.signOut).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(await screen.findByText('Password updated')).toBeVisible();
    expect(update).toHaveBeenCalledWith({ password });
    expect(auth.signOut).toHaveBeenCalledOnce();
  });
});
