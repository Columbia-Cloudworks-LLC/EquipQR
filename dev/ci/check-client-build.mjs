import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function hasServerMaterial(content) {
  if (/sb_secret_[a-zA-Z0-9_-]{16,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|EQUIPQR_BUILD_ONLY_SENTINEL/.test(content)) return true;
  for (const [, payload] of content.matchAll(/eyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/g)) {
    try {
      if (JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))?.role === 'service_role') return true;
    } catch {
      // Text that happens to look like a token.
    }
  }
  return false;
}

export function verifyClientBuild(root) {
  // Read the emitted bytes including source maps, without logging contents or filenames.
  let foundShell = false;
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error('Unexpected symlink in client build');
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    if (file === join(root, 'index.html')) foundShell = true;
    if (hasServerMaterial(readFileSync(file, 'latin1'))) {
      throw new Error('Server-only material in client build. Deployment blocked.');
    }
  }
  if (!foundShell) throw new Error('Missing client entry point');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyClientBuild(resolve('dist'));
  console.log('Client artifact check passed');
}
