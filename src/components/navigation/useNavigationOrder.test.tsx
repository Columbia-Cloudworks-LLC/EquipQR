import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CookieConsentProvider } from '@/contexts/CookieConsentContext';
import { applyCookieConsentDecision } from '@/lib/cookieConsent';
import { defaultOrder, type Layout, type NavigationOrder } from './navigation';
import { navigationKey, useNavigationOrder } from './useNavigationOrder';

const defaults = defaultOrder({ parts: true, reports: true, admin: true, shopAdmin: true });
const changed: NavigationOrder = { ...defaults, workspace: [...defaults.workspace].reverse(), mobile: [...defaults.mobile].reverse() };
const desktop = { user: 'ada', org: 'apex', layout: 'desktop' as Layout };
const key = navigationKey(desktop.user, desktop.org, desktop.layout);

function mount() {
  return renderHook(({ user, org, layout }) => useNavigationOrder(navigationKey(user, org, layout), layout, defaults), {
    initialProps: desktop, wrapper: CookieConsentProvider,
  });
}

describe('navigation preference storage', () => {
  beforeEach(() => { applyCookieConsentDecision('accepted'); });
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('scopes saved orders by account, organization and layout, including after a reload', () => {
    const first = mount();
    act(() => { expect(first.result.current.save(changed)).toBe(true); });
    expect(first.result.current.order.workspace[0]).toBe('reports');
    first.rerender({ ...desktop, user: 'another' });
    expect(first.result.current.order).toEqual(defaults);
    first.rerender({ ...desktop, org: 'metro' });
    expect(first.result.current.order).toEqual(defaults);
    first.rerender({ ...desktop, layout: 'mobile' });
    expect(first.result.current.order).toEqual(defaults);
    act(() => { first.result.current.save(changed); });
    expect(first.result.current.order.mobile[0]).toBe('parts');
    first.unmount();
    const second = mount();
    expect(second.result.current.order.workspace[0]).toBe('reports');
    act(() => { second.result.current.save(defaults); });
    expect(localStorage.getItem(key)).toBeNull();
    second.rerender({ ...desktop, layout: 'mobile' });
    expect(second.result.current.order.mobile[0]).toBe('parts');
    act(() => { applyCookieConsentDecision('rejected'); });
    expect(localStorage.getItem(navigationKey('ada', 'apex', 'mobile'))).toBeNull();
  });

  it.each(['storage blocked', 'consent rejected'])('uses only temporary state with %s', reason => {
    if (reason === 'consent rejected') applyCookieConsentDecision('rejected');
    const first = mount();
    if (reason === 'storage blocked') vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Blocked'); });
    act(() => { expect(first.result.current.save(changed)).toBe(false); });
    expect(first.result.current.order.workspace[0]).toBe('reports');
    expect(localStorage.getItem(key)).toBeNull();
    first.rerender({ ...desktop, org: 'metro' });
    expect(first.result.current.order).toEqual(defaults);
    first.unmount();
    expect(mount().result.current.order).toEqual(defaults);
  });
});
