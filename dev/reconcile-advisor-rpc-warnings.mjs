#!/usr/bin/env node
// Input is one flagged function per line from the Supabase advisor export.
// The business allowlist never exempts an exposed privileged function.
import fs from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node dev/reconcile-advisor-rpc-warnings.mjs <path-to-names.txt>');
  process.exitCode = 2;
} else {
  const count = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(line => line.trim()).length;
  console.log(`Exposed privileged function findings: ${count}`);
  process.exitCode = count === 0 ? 0 : 1;
}
