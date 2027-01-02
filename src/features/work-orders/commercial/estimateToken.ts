// Strip the bearer fragment before routing, auth initialization and analytics.
// No cookie, web storage, referrer or query string carries this secret.
function readFragment() {
  if (typeof window === 'undefined' || !/^\/estimate\/?$/.test(location.pathname)) return '';
  const token = location.hash.slice(1);
  history.replaceState(history.state, '', location.pathname);
  return /^[a-f0-9]{64}$/.test(token) ? token : '';
}

let current = readFragment();
const listeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  // Opening another approval link in this tab may only change the fragment.
  window.addEventListener('hashchange', () => {
    if (!/^\/estimate\/?$/.test(location.pathname)) return;
    // The global skip link and Back from that anchor are document navigation.
    if (!location.hash || location.hash === '#main-content') return;
    current = readFragment();
    for (const notify of listeners) notify();
  });
}

export function getEstimateToken() {
  return current;
}

export function subscribeToEstimate(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}
