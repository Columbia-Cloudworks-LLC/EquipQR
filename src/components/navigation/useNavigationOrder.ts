import { useState, useSyncExternalStore } from 'react';
import { useCookieConsent } from '@/contexts/CookieConsentContext';
import { getPreferenceLocalStorage, setPreferenceLocalStorage, removePreferenceLocalStorage } from '@/lib/cookieConsent';
import { readOrder, serializeOrder, type Layout, type NavigationOrder } from './navigation';

const changed = 'equipqr:navigation-changed';

function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(changed, notify);
  };
}

export function navigationKey(user: string, organization: string, layout: Layout) {
  return ['equipqr', 'navigation', 'v1', user, organization, layout].join(':');
}

export function useNavigationOrder(key: string, layout: Layout, defaults: NavigationOrder) {
  const { canUsePreferences } = useCookieConsent();
  const [temporary, setTemporary] = useState<Record<string, string>>({});
  const stored = useSyncExternalStore(subscribe, () => canUsePreferences ? getPreferenceLocalStorage(key) : null);
  const order = readOrder(defaults, temporary[key] ?? stored, layout);

  function save(next: NavigationOrder) {
    const value = serializeOrder(next, layout);
    const reset = value === serializeOrder(defaults, layout);
    let persisted = false;
    if (canUsePreferences) {
      if (reset) {
        removePreferenceLocalStorage(key);
        persisted = getPreferenceLocalStorage(key) === null;
      } else {
        persisted = setPreferenceLocalStorage(key, value);
      }
    }
    setTemporary(current => {
      const copy = { ...current };
      if (persisted) delete copy[key];
      else copy[key] = value;
      return copy;
    });
    if (persisted) window.dispatchEvent(new Event(changed));
    return persisted;
  }

  return { order, save, canUsePreferences };
}
