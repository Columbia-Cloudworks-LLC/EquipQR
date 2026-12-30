import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceReconnect } from './useWorkspaceReconnect';

let userId: string;
let state: { workspaceReconnect: { organizationId: string; domain: string } } | null;

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: userId } }) }));
vi.mock('react-router-dom', () => ({ useLocation: () => ({ state }) }));

function disconnect() {
  state = { workspaceReconnect: { organizationId: 'shop', domain: 'example.test' } };
  const hook = renderHook(() => useWorkspaceReconnect('shop', false));
  expect(hook.result.current?.domain).toBe('example.test');
  hook.unmount();
  state = null;
}

describe('Workspace reconnect guidance', () => {
  beforeEach(() => {
    userId = 'owner';
    state = null;
    sessionStorage.clear();
  });

  it('survives a canceled OAuth redirect only for the same user and organization', () => {
    disconnect();
    expect(renderHook(() => useWorkspaceReconnect('other', false)).result.current).toBeNull();
    userId = 'other';
    expect(renderHook(() => useWorkspaceReconnect('shop', false)).result.current).toBeNull();
    userId = 'owner';
    const hook = renderHook(connected => useWorkspaceReconnect('shop', connected), { initialProps: false });
    expect(hook.result.current?.domain).toBe('example.test');
    hook.rerender(true);
    expect(hook.result.current).toBeNull();
    hook.rerender(false);
    expect(hook.result.current).toBeNull();
  });

  it('expires stale guidance', () => {
    disconnect();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 16 * 60 * 1000);
    try {
      expect(renderHook(() => useWorkspaceReconnect('shop', false)).result.current).toBeNull();
    } finally {
      clock.mockRestore();
    }
  });

  it('still shows immediate guidance with blocked session storage', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    try {
      disconnect();
    } finally {
      write.mockRestore();
    }
  });
});
