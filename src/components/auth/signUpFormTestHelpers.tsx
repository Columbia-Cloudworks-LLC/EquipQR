import React from 'react';
import type { Session } from '@supabase/supabase-js';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import SignUpForm from './SignUpForm';
import * as authSignupService from '@/services/authSignupService';

export const mockSignUpWithEmail = vi.mocked(authSignupService.signUpWithEmail);
export const mockGetCurrentAuthSession = vi.mocked(authSignupService.getCurrentAuthSession);

export const defaultSignUpFormProps = {
  onSuccess: vi.fn(),
  onError: vi.fn(),
  onGoogleSignUp: vi.fn(),
  isLoading: false,
  setIsLoading: vi.fn(),
};

export function revealEmailSignup(): void {
  const reveal = screen.queryByRole('button', { name: /sign up with email/i });
  if (reveal) {
    fireEvent.click(reveal);
  }
}

export const withRouter = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>);

export interface SignUpFormData {
  name?: string;
  email?: string;
  organization?: string;
  password?: string;
  confirmPassword?: string;
  verifyCaptcha?: boolean;
}

export const fillSignUpFormFast = (overrides: SignUpFormData = {}) => {
  const defaults: SignUpFormData = {
    name: 'John Doe',
    email: 'john@example.com',
    organization: 'Test Org',
    password: 'SecurePass1!',
    confirmPassword: 'SecurePass1!',
    verifyCaptcha: true,
  };
  const data = { ...defaults, ...overrides };

  revealEmailSignup();

  if (data.name !== undefined) {
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: data.name } });
  }
  if (data.email !== undefined) {
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: data.email } });
  }
  if (data.organization !== undefined) {
    fireEvent.change(screen.getByLabelText(/organization name/i), {
      target: { value: data.organization },
    });
  }
  if (data.password !== undefined) {
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: data.password } });
  }
  if (data.confirmPassword !== undefined) {
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: data.confirmPassword },
    });
  }
  fireEvent.click(screen.getByLabelText(/I have read and agree/i));
  if (data.verifyCaptcha) {
    fireEvent.click(screen.getByRole('button', { name: /verify captcha/i }));
  }
};

export function setupFastUser() {
  return userEvent.setup({ delay: null });
}

export function renderSignUpWithPasswordFields() {
  withRouter(<SignUpForm {...defaultSignUpFormProps} />);
  revealEmailSignup();
  return {
    passwordInput: screen.getByLabelText('Password'),
    confirmPasswordInput: screen.getByLabelText(/confirm password/i),
  };
}

export function setupSignUpPasswordFields() {
  const user = setupFastUser();
  const fields = renderSignUpWithPasswordFields();
  return { user, ...fields };
}

export function signupSession(id: string): Session {
  return {
    access_token: 'test-access-token-' + id,
    refresh_token: 'test-refresh-token',
    expires_in: 3600,
    token_type: 'bearer',
    user: { id, aud: 'authenticated', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {} },
  };
}

export function setupSignUpFormBeforeEach(): void {
  vi.clearAllMocks();
  const session = signupSession('u1');
  mockSignUpWithEmail.mockResolvedValue({ error: null, data: { user: session.user, session } });
  mockGetCurrentAuthSession.mockResolvedValue({ session });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === 'string' ? input : input instanceof Request ? input.url : input.toString();
      if (url.includes('record-terms-acceptance')) {
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response('not mocked', { status: 500 });
    }),
  );
}
