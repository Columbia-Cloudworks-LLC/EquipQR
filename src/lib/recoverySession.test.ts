// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import { syncRecoverySession } from './recoverySession';

function session(id: string): Session {
  return {
    user: { id: 'account', app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '' },
    access_token: 'sample.' + btoa(JSON.stringify({ session_id: id })) + '.fixture',
    token_type: 'bearer', expires_in: 3600, refresh_token: 'test',
  };
}

afterEach(() => sessionStorage.clear());

it('restores only the recovery session in this tab and clears it on exit', () => {
  expect(syncRecoverySession('PASSWORD_RECOVERY', session('a'))).toBe('account');
  expect(syncRecoverySession('INITIAL_SESSION', session('a'))).toBe('account');
  expect(syncRecoverySession('SIGNED_IN', session('b'))).toBeNull();
  expect(syncRecoverySession('INITIAL_SESSION', session('a'))).toBeNull();
  syncRecoverySession('PASSWORD_RECOVERY', session('c'));
  syncRecoverySession('SIGNED_OUT', null);
  expect(syncRecoverySession('INITIAL_SESSION', session('c'))).toBeNull();
});
