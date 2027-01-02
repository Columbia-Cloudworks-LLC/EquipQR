// Preview deploys can leave retired functions active. Inspect metadata only.
// The persistent branch may be mid-deploy, so both differences are advisory.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PREVIEW_REF = 'uzvtxxvgjzstndbyrwxg';
const functionsDir = join(import.meta.dirname, '../../supabase/functions');

export function comparePreviewFunctions(remote, directory = functionsDir) {
  const expected = new Set(readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('_')
      && existsSync(join(directory, entry.name, 'index.ts')))
    .map(entry => entry.name));
  if (!expected.size || !Array.isArray(remote) || remote.some(entry =>
    typeof entry?.status !== 'string' || typeof entry.slug !== 'string'
      || !/^[a-zA-Z0-9_-]+$/.test(entry.slug))) {
    throw new Error('Incomplete function inventory.');
  }
  const active = new Set(remote.filter(entry => entry.status === 'ACTIVE').map(entry => entry.slug));
  return {
    extra: [...active].filter(name => !expected.has(name)).sort(),
    missing: [...expected].filter(name => !active.has(name)).sort(),
  };
}

export async function reportPreviewFunctions({ projectRef, token, fetchImpl }) {
  if (projectRef !== PREVIEW_REF) return;
  const warn = message => process.stderr.write(`::warning title=Preview Edge Functions::${message}\n`);
  try {
    const response = await fetchImpl(`https://api.supabase.com/v1/projects/${PREVIEW_REF}/functions`, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error('Function list unavailable.');
    const { extra, missing } = comparePreviewFunctions(await response.json());
    if (extra.length) warn(`${extra.length} active without a source entry point — ${extra.join(', ')}`);
    if (missing.length) warn(`${missing.length} source entries without an active deployment — ${missing.join(', ')}`);
    if (!extra.length && !missing.length) process.stdout.write('Preview Edge Functions match the checkout.\n');
  } catch {
    warn('Could not compare the active preview functions with the checkout. Verify the inventory separately.');
  }
}
