import { formatDistanceToNow, isValid, parseISO } from 'date-fns';

export function fleetFreshness(locations: readonly { location_updated_at?: string | null }[]) {
  const mostRecent = locations
    .flatMap(location => location.location_updated_at ? [parseISO(location.location_updated_at)] : [])
    .filter(isValid)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  if (!mostRecent) return null;
  const age = Date.now() - mostRecent.getTime();
  return {
    isStale: age > 86_400_000,
    label: formatDistanceToNow(mostRecent, { addSuffix: true }),
    days: Math.floor(age / 86_400_000),
  };
}
