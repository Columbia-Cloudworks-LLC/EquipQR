import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compareSemver } from './verify-release-metadata.mjs';

// GHSA-p9q2-3w37-w9wr affected both hoisted and nested minimatch 11 installs.
// Check resolved versions, since a patched top-level override alone missed ESLint.
it.each(['package-lock.json', 'docs/package-lock.json'])(
  '%s keeps minimatch 11 at or above 11.0.25',
  (file) => {
    const { packages } = JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
    const affected = [];
    for (const [path, pkg] of Object.entries(packages)) {
      const name = pkg.name ?? path.split('node_modules/').at(-1);
      if (name !== 'minimatch' || !pkg.version?.startsWith('11.')) continue;

      const [version, prerelease] = pkg.version.split('+')[0].split('-');
      const order = compareSemver(version, '11.0.25');
      if (order === -1 || (order === 0 && prerelease)) {
        affected.push(`${path}@${pkg.version}`);
      }
    }
    expect(affected, 'Update the affected minimatch copies in the lockfile').toEqual([]);
  },
);
