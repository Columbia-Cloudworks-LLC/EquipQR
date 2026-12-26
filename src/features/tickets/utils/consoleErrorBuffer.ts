import { errorKinds } from '../../../../supabase/functions/_shared/ticket-data';

const buffer: string[] = [];
let initialized = false;
function category(value: unknown) {
  if (value instanceof Error && errorKinds.includes(value.name)) return value.name;
  const message = value instanceof Error ? value.message : typeof value === 'string' ? value : '';
  if (/network|failed to fetch/i.test(message)) return 'Network error';
  if (/timeout|timed out/i.test(message)) return 'Timeout';
  if (/permission denied|forbidden/i.test(message)) return 'Permission denied';
  if (/request failed/i.test(message)) return 'Request failed';
  return 'Console error';
}

// Never hold raw console arguments, logs, stack traces or IDs in the report buffer.
export function initConsoleErrorCapture() {
  if (initialized) return;
  initialized = true;
  const original = console.error;
  console.error = (...args: unknown[]) => {
    try {
      buffer.push(category(args[0]));
      if (buffer.length > 10) buffer.shift();
    } finally {
      original.apply(console, args);
    }
  };
}
export function getRecentErrors() {
  return [...buffer];
}
export function clearRecentErrors() {
  buffer.length = 0;
}
