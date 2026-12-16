// Strip the bearer fragment before routing, auth initialization and analytics.
// No cookie, web storage, referrer or query string carries this secret.
function readFragment() {
  if (typeof window === 'undefined' || !/^\/estimate\/?$/.test(location.pathname)) return '';
  const token = location.hash.slice(1);
  history.replaceState(history.state, '', location.pathname);
  return /^[a-f0-9]{64}$/.test(token) ? token : '';
}

export const estimateToken = readFragment();
